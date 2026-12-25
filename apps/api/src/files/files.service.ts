import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { Tx } from '@sc/db';
import { FILE_MAX_BYTES, FILE_PART_BYTES, OWN_FILE_KINDS, partsOf, type FileBegin, type FileKind, type FilePatch, type FileQuery } from '@sc/schemas';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { restoredId } from '../common/restored-id.js';
import { CONFIG, type Config } from '../config.js';
import { editableCourse, visibleCourse } from '../courses/courses.service.js';
import { FileStore } from './file-store.js';
import { sniff, typeOf } from './sniff.js';

const who = () => ({ userId: ctx().userId!, universityId: ctx().universityId! });
const notFound = () => new NotFoundException('File not found');
const MB = 1024 * 1024;

/** What a file is called until its first part has arrived and shows what it really is. */
const UNKNOWN = 'application/octet-stream';

/** An upload nobody finished is cleared away after this long. */
const ABANDONED_MS = 24 * 3600_000;

const TOO_BIG: Record<FileKind, string> = { audio: 'Recordings can be up to 60 MB', photo: 'Photos can be up to 15 MB', pdf: 'PDFs can be up to 30 MB', upload: 'Files can be up to 15 MB' };

const WRONG_KIND: Record<Exclude<FileKind, 'upload'>, string> = {
  photo: 'Choose a photo (JPG, PNG, WebP, GIF or HEIC)', audio: 'Choose a sound recording (M4A, MP3, WAV, OGG or WebM)', pdf: 'This is not a PDF file',
};

type FileRow = { id: string; kind: string; courseId: string | null; noteId: string | null; folderId: string | null; title: string; filename: string; mime: string; size: number; parts: number; durationSec: number | null; thumb: Uint8Array | null; createdAt: Date };
const dto = (f: FileRow) => ({
  id: f.id, kind: f.kind, courseId: f.courseId, noteId: f.noteId, folderId: f.folderId, title: f.title, filename: f.filename, mime: f.mime, size: f.size, parts: f.parts, durationSec: f.durationSec,
  thumb: f.thumb ? `data:${sniff(f.thumb)?.mime ?? 'image/webp'};base64,${Buffer.from(f.thumb).toString('base64')}` : null, createdAt: f.createdAt,
});

/**
 * A person's own photos, voice recordings and PDFs on their courses and notes. Row-level security keeps each file to the person who
 * added it. The bytes are kept in parts (see FileStore for where), because the host limits each request to about 4.5 MB.
 */
@Injectable()
export class FilesService {
  constructor(
    private readonly db: DbService,
    private readonly store: FileStore,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  list(q: FileQuery) {
    return this.db.tx(async (tx) => {
      const files = await tx.studyFile.findMany({
        where: { status: 'ready', kind: { in: [...OWN_FILE_KINDS] }, ...(q.courseId ? { courseId: q.courseId } : { noteId: q.noteId! }) },
        orderBy: { createdAt: 'desc' },
      });
      return { files: files.map(dto), storage: await this.storage(tx) };
    });
  }

  /** Announces a file: checks there is room for it, and says how to send it. */
  begin(body: FileBegin) {
    const kind: FileKind = body.kind;
    if (body.size > FILE_MAX_BYTES[kind]) throw new PayloadTooLargeException(TOO_BIG[kind]);
    const thumb = body.thumb ? Buffer.from(body.thumb, 'base64') : null;
    if (thumb && sniff(thumb)?.kind !== 'photo') throw new BadRequestException('The preview is not a picture');
    return this.db.tx(async (tx) => {
      await tx.studyFile.deleteMany({ where: { OR: [{ status: 'uploading' }, { kind: 'upload' }], createdAt: { lt: new Date(Date.now() - ABANDONED_MS) } } });
      if (body.courseId) await (kind === 'upload' ? editableCourse(tx, body.courseId) : visibleCourse(tx, body.courseId));
      if (body.noteId && !(await tx.studyNote.findFirst({ where: { id: body.noteId }, select: { id: true } }))) throw new NotFoundException('Note not found');
      if (body.folderId) await this.folderOn(tx, body.folderId, body.courseId!);
      let id: string | undefined;
      if (body.restoreOf) {
        id = restoredId(who(), body.restoreOf);
        const there = await tx.studyFile.findFirst({ where: { id }, select: { status: true } });
        if (there?.status === 'ready') throw new ConflictException('That file is already here');
        if (there) await tx.studyFile.delete({ where: { id } });
      }
      await this.checkRoom(tx, body.size);
      const f = await tx.studyFile.create({
        data: {
          ...(id ? { id } : {}), ...who(), kind, title: body.title, filename: body.filename.replace(/[\\/]/g, '_'), mime: UNKNOWN, size: body.size, parts: partsOf(body.size),
          courseId: body.courseId ?? null, noteId: body.noteId ?? null, folderId: kind === 'upload' ? null : (body.folderId ?? null), durationSec: body.durationSec ?? null, thumb: thumb && (kind === 'photo' || kind === 'pdf') ? new Uint8Array(thumb) : null,
        },
      });
      return { id: f.id, parts: f.parts, partBytes: FILE_PART_BYTES };
    });
  }

  /** One part, in any order. Sending a part again replaces it, so a broken connection can be tried again. */
  async putPart(id: string, n: number, bytes: Buffer | undefined) {
    if (!bytes?.length) throw new BadRequestException('Choose a file to upload');
    const expected = async (tx: Tx) => {
      const f = await tx.studyFile.findFirst({ where: { id, status: 'uploading' } });
      if (!f) throw notFound();
      if (n < 0 || n >= f.parts) throw new BadRequestException('There is no such part');
      if (bytes.length !== (n === f.parts - 1 ? f.size - (f.parts - 1) * FILE_PART_BYTES : FILE_PART_BYTES)) throw new BadRequestException('That part is not the right size');
    };
    await this.db.tx(expected);
    const kept = await this.store.keep(bytes);
    return this.db.tx(async (tx) => {
      // Again, because it may have been deleted while the bytes were put away.
      await expected(tx);
      await tx.studyFilePart.deleteMany({ where: { fileId: id, n } });
      await this.store.saved(tx, kept);
      await tx.studyFilePart.create({ data: { fileId: id, n, ...who(), ...kept } });
      if (n === 0) await tx.studyFile.update({ where: { id }, data: { mime: sniff(bytes)?.mime ?? UNKNOWN } });
      return { ok: true };
    }, 30_000);
  }

  /** Checks every part arrived and that the file is what it says, then shows it. */
  complete(id: string) {
    return this.db.tx(async (tx) => {
      const f = await tx.studyFile.findFirst({ where: { id, status: 'uploading' } });
      if (!f) throw notFound();
      if ((await tx.studyFilePart.count({ where: { fileId: id } })) !== f.parts) throw new BadRequestException('Part of the file is missing. Try again.');
      const type = typeOf(f.mime);
      if (f.kind !== 'upload' && type?.kind !== f.kind) {
        throw new UnsupportedMediaTypeException(WRONG_KIND[f.kind as keyof typeof WRONG_KIND]);
      }
      // The saved name ends in what the file really is, so it opens on the device it is saved to.
      const filename = f.kind === 'upload' ? f.filename : `${f.filename.replace(/\.[A-Za-z0-9]{1,5}$/, '') || f.kind}.${type!.ext}`;
      return dto(await tx.studyFile.update({ where: { id }, data: { status: 'ready', filename } }));
    });
  }

  async part(id: string, n: number) {
    const kept = await this.db.tx(async (tx) => {
      const p = await tx.studyFilePart.findFirst({ where: { fileId: id, n, file: { status: 'ready' } }, include: { file: { select: { size: true } } } });
      if (!p) throw notFound();
      await this.store.countDownload(tx, Math.min(FILE_PART_BYTES, p.file.size - n * FILE_PART_BYTES));
      return p;
    });
    return this.store.read(kept);
  }

  update(id: string, body: FilePatch) {
    return this.db.tx(async (tx) => {
      const f = await tx.studyFile.findFirst({ where: { id }, select: { courseId: true } });
      if (!f) throw notFound();
      if (body.folderId) {
        if (!f.courseId) throw new BadRequestException('Folders are on courses');
        await this.folderOn(tx, body.folderId, f.courseId);
      }
      return dto(await tx.studyFile.update({ where: { id }, data: { title: body.title, folderId: body.folderId } }));
    });
  }

  /** One of the person's folders on this course. */
  private async folderOn(tx: Tx, folderId: string, courseId: string) {
    if (!(await tx.courseFolder.findFirst({ where: { id: folderId, courseId }, select: { id: true } }))) throw new NotFoundException('Folder not found');
  }

  remove(id: string) {
    return this.db.tx(async (tx) => {
      if (!(await tx.studyFile.findFirst({ where: { id }, select: { id: true } }))) throw notFound();
      await tx.studyFile.delete({ where: { id } });
    });
  }

  /** A finished upload's bytes, joined. For turning it into course material. */
  async uploaded(tx: Tx, id: string, courseId: string) {
    const f = await tx.studyFile.findFirst({ where: { id, courseId, kind: 'upload', status: 'ready' } });
    if (!f) throw notFound();
    const parts = await tx.studyFilePart.findMany({ where: { fileId: id }, orderBy: { n: 'asc' } });
    return { originalname: f.filename, buffer: Buffer.concat(await Promise.all(parts.map((p) => this.store.read(p)))), size: f.size };
  }

  /** What fills this person's storage, by kind. */
  storageUse() {
    return this.db.tx(async (tx) => ({ kinds: await this.kinds(tx), ...(await this.storage(tx)) }));
  }

  /**
   * How much this person keeps, and how much they may. It is one storage for everything, never divided: all of it can go to one
   * course, and every space they have counts together, with the course materials of their own.
   */
  async storage(tx: Tx) {
    const used = (await this.kinds(tx)).reduce((sum, k) => sum + k.size, 0);
    return { used, limit: (this.config.STORAGE_PER_PERSON_MB ?? (this.store.on ? 5120 : 150)) * MB };
  }

  private async kinds(tx: Tx): Promise<{ kind: FileKind | 'material'; files: number; size: number }[]> {
    const rows = await tx.$queryRaw<{ kind: FileKind | 'material'; files: number; size: bigint }[]>`SELECT kind, files, size FROM app_storage_used()`;
    return rows.map((r) => ({ ...r, size: Number(r.size) }));
  }

  /** Refuses a file that would go over the person's space, or fill the space everyone shares. */
  async checkRoom(tx: Tx, size: number) {
    const { used, limit } = await this.storage(tx);
    if (used + size > limit) {
      throw new PayloadTooLargeException({ code: 'storage_full', message: 'Your storage is full. Save some recordings or photos to your device, then delete them here.' });
    }
    if (!(await this.store.hasRoom(tx, size))) {
      throw new PayloadTooLargeException({ code: 'storage_full', message: 'The app’s storage is full for now, so new files cannot be added. Everything already here is safe.' });
    }
  }
}
