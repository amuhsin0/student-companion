import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { FolderInput, FolderPatch, FolderPlace } from '@sc/schemas';
import { ZodPipe } from '../common/zod.pipe.js';
import { FoldersService } from './folders.service.js';

const uuid = new ParseUUIDPipe();

/** A person's own folders on a course. Photos and recordings move with PATCH /files/:id; course materials with PUT here. */
@Controller()
export class FoldersController {
  constructor(private readonly folders: FoldersService) {}

  @Get('courses/:id/folders')
  list(@Param('id', uuid) courseId: string) {
    return this.folders.list(courseId);
  }

  @Post('courses/:id/folders')
  create(@Param('id', uuid) courseId: string, @Body(new ZodPipe(FolderInput)) body: FolderInput) {
    return this.folders.create(courseId, body);
  }

  @Patch('folders/:id')
  update(@Param('id', uuid) id: string, @Body(new ZodPipe(FolderPatch)) body: FolderPatch) {
    return this.folders.update(id, body);
  }

  @Delete('folders/:id')
  @HttpCode(204)
  remove(@Param('id', uuid) id: string) {
    return this.folders.remove(id);
  }

  @Put('documents/:id/folder')
  placeDocument(@Param('id', uuid) id: string, @Body(new ZodPipe(FolderPlace)) body: FolderPlace) {
    return this.folders.placeDocument(id, body.folderId);
  }
}
