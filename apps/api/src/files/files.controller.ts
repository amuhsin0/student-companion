import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { FILE_PART_BYTES, FileBegin, FilePatch, FileQuery } from '@sc/schemas';
import { memoryStorage } from 'multer';
import { RateLimit } from '../common/rate-limit.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { FilesService } from './files.service.js';

const uuid = new ParseUUIDPipe();

/** A person's own photos and voice recordings: announced, sent in parts, then completed. Fetched in the same parts. */
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Get()
  list(@Query(new ZodPipe(FileQuery)) q: FileQuery) {
    return this.files.list(q);
  }

  /** What fills the person's storage, for Settings. */
  @Get('storage')
  storage() {
    return this.files.storageUse();
  }

  @Post()
  @RateLimit('files')
  begin(@Body(new ZodPipe(FileBegin)) body: FileBegin) {
    return this.files.begin(body);
  }

  @Put(':id/parts/:n')
  // One byte over is still read here, so the service can say what is wrong with it.
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: FILE_PART_BYTES + 1, files: 1 } }))
  putPart(@Param('id', uuid) id: string, @Param('n', ParseIntPipe) n: number, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.files.putPart(id, n, file?.buffer);
  }

  @Post(':id/complete')
  @HttpCode(200)
  complete(@Param('id', uuid) id: string) {
    return this.files.complete(id);
  }

  @Get(':id/parts/:n')
  async part(@Param('id', uuid) id: string, @Param('n', ParseIntPipe) n: number) {
    const bytes = await this.files.part(id, n);
    return new StreamableFile(bytes, { type: 'application/octet-stream', disposition: 'attachment', length: bytes.length });
  }

  @Patch(':id')
  update(@Param('id', uuid) id: string, @Body(new ZodPipe(FilePatch)) body: FilePatch) {
    return this.files.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', uuid) id: string) {
    return this.files.remove(id);
  }
}
