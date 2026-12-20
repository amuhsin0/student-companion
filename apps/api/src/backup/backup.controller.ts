import { Controller, Get, HttpCode, Post, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { RateLimit } from '../common/rate-limit.js';
import { BackupService } from './backup.service.js';

/** Settings › Backup. The website adds the photos, recordings and materials to this JSON, and takes them back out of the file. */
@Controller('me')
export class BackupController {
  constructor(private readonly backup: BackupService) {}

  @Get('backup')
  @RateLimit('export')
  async make() {
    const gz = await this.backup.make();
    return new StreamableFile(gz, { type: 'application/octet-stream', disposition: 'attachment', length: gz.length });
  }

  /** multipart/form-data with the gzipped JSON in "file". */
  @Post('restore')
  @HttpCode(200)
  @RateLimit('export')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1 } }))
  restore(@UploadedFile() file: Express.Multer.File | undefined) {
    return this.backup.restore(file?.buffer);
  }
}
