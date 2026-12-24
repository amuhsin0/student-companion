import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { LinkInput, LinkPatch } from '@sc/schemas';
import { ZodPipe } from '../common/zod.pipe.js';
import { LinksService } from './links.service.js';

const uuid = new ParseUUIDPipe();

/** A person's own useful links on a course. */
@Controller()
export class LinksController {
  constructor(private readonly links: LinksService) {}

  @Get('courses/:id/links')
  list(@Param('id', uuid) courseId: string) {
    return this.links.list(courseId);
  }

  @Post('courses/:id/links')
  create(@Param('id', uuid) courseId: string, @Body(new ZodPipe(LinkInput)) body: LinkInput) {
    return this.links.create(courseId, body);
  }

  @Patch('links/:id')
  update(@Param('id', uuid) id: string, @Body(new ZodPipe(LinkPatch)) body: LinkPatch) {
    return this.links.update(id, body);
  }

  @Delete('links/:id')
  @HttpCode(204)
  remove(@Param('id', uuid) id: string) {
    return this.links.remove(id);
  }
}
