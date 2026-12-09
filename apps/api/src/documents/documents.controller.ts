import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DocumentFields, DocumentPatch, DocumentSearch } from '@sc/schemas';
import { memoryStorage } from 'multer';
import { RateLimit } from '../common/rate-limit.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DocumentsService } from './documents.service.js';
import { MAX_BYTES } from './extract.js';

const uuid = new ParseUUIDPipe();

/** Course materials. Upload is multipart/form-data with a "file" field and an optional "title". */
@Controller()
export class DocumentsController {
  constructor(private readonly docs: DocumentsService) {}

  @Get('courses/:id/documents')
  list(@Param('id', uuid) courseId: string) {
    return this.docs.list(courseId);
  }

  @Post('courses/:id/documents')
  @RateLimit('upload')
  // One byte over the limit is still accepted here, so the service can answer with a clear 413.
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_BYTES + 1, files: 1, fields: 5 } }))
  upload(@Param('id', uuid) courseId: string, @UploadedFile() file: Express.Multer.File | undefined, @Body(new ZodPipe(DocumentFields)) fields: DocumentFields) {
    return this.docs.upload(courseId, file, fields);
  }

  @Get('documents/search')
  search(@Query(new ZodPipe(DocumentSearch)) q: DocumentSearch) {
    return this.docs.search(q.q, q.courseId);
  }

  @Get('documents/:id')
  get(@Param('id', uuid) id: string) {
    return this.docs.get(id);
  }

  @Get('documents/:id/text')
  text(@Param('id', uuid) id: string) {
    return this.docs.text(id);
  }

  @Get('documents/:id/file')
  async file(@Param('id', uuid) id: string) {
    const f = await this.docs.file(id);
    return new StreamableFile(f.bytes, {
      type: f.mime,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
      length: f.bytes.length,
    });
  }

  @Patch('documents/:id')
  update(@Param('id', uuid) id: string, @Body(new ZodPipe(DocumentPatch)) body: DocumentPatch) {
    return this.docs.update(id, body);
  }

  @Delete('documents/:id')
  remove(@Param('id', uuid) id: string) {
    return this.docs.remove(id);
  }
}
