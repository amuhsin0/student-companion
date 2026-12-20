import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  AnnouncementInput,
  COVER_MAX_BYTES,
  CourseAssessmentInput,
  CourseAssessmentPatch,
  CourseInput,
  CoursePatch,
  CourseQuery,
  CourseSessionInput,
  CourseTopicInput,
  CourseTopicPatch,
  EnrollInput,
} from '@sc/schemas';
import { memoryStorage } from 'multer';
import { Roles } from '../auth/decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CoursesService } from './courses.service.js';

const uuid = new ParseUUIDPipe();

/**
 * My Courses: the university's official courses. Any member reaches these routes; the service
 * decides per course what they may see and change (enrolled, lecturer, admin).
 */
@Controller('courses')
export class CoursesController {
  constructor(private readonly courses: CoursesService) {}

  @Get()
  list(@Query(new ZodPipe(CourseQuery)) q: CourseQuery) {
    return this.courses.list(q);
  }
  @Get(':id')
  get(@Param('id', uuid) id: string) {
    return this.courses.get(id);
  }
  @Roles('UNIVERSITY_ADMIN', 'DEPARTMENT_ADMIN')
  @Post()
  create(@Body(new ZodPipe(CourseInput)) body: CourseInput) {
    return this.courses.create(body);
  }
  @Patch(':id')
  update(@Param('id', uuid) id: string, @Body(new ZodPipe(CoursePatch)) body: CoursePatch) {
    return this.courses.update(id, body);
  }

  /** The cover photo: multipart/form-data with a "file" field. */
  @Put(':id/cover')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: COVER_MAX_BYTES + 1, files: 1, fields: 0 } }))
  setCover(@Param('id', uuid) id: string, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.courses.setCover(id, file);
  }
  @Delete(':id/cover')
  removeCover(@Param('id', uuid) id: string) {
    return this.courses.removeCover(id);
  }
  @Get(':id/cover')
  async cover(@Param('id', uuid) id: string) {
    const c = await this.courses.cover(id);
    return new StreamableFile(c.bytes, { type: c.mime, length: c.bytes.length });
  }

  @Post(':id/topics')
  addTopic(@Param('id', uuid) id: string, @Body(new ZodPipe(CourseTopicInput)) body: CourseTopicInput) {
    return this.courses.addTopic(id, body);
  }
  @Patch(':id/topics/:tid')
  updateTopic(@Param('id', uuid) id: string, @Param('tid', uuid) tid: string, @Body(new ZodPipe(CourseTopicPatch)) body: CourseTopicPatch) {
    return this.courses.updateTopic(id, tid, body);
  }
  @Delete(':id/topics/:tid')
  removeTopic(@Param('id', uuid) id: string, @Param('tid', uuid) tid: string) {
    return this.courses.removeTopic(id, tid);
  }

  @Post(':id/assessments')
  addAssessment(@Param('id', uuid) id: string, @Body(new ZodPipe(CourseAssessmentInput)) body: CourseAssessmentInput) {
    return this.courses.addAssessment(id, body);
  }
  @Patch(':id/assessments/:aid')
  updateAssessment(@Param('id', uuid) id: string, @Param('aid', uuid) aid: string, @Body(new ZodPipe(CourseAssessmentPatch)) body: CourseAssessmentPatch) {
    return this.courses.updateAssessment(id, aid, body);
  }
  @Delete(':id/assessments/:aid')
  removeAssessment(@Param('id', uuid) id: string, @Param('aid', uuid) aid: string) {
    return this.courses.removeAssessment(id, aid);
  }

  @Post(':id/sessions')
  addSession(@Param('id', uuid) id: string, @Body(new ZodPipe(CourseSessionInput)) body: CourseSessionInput) {
    return this.courses.addSession(id, body);
  }
  @Delete(':id/sessions/:sid')
  removeSession(@Param('id', uuid) id: string, @Param('sid', uuid) sid: string) {
    return this.courses.removeSession(id, sid);
  }

  @Post(':id/announcements')
  announce(@Param('id', uuid) id: string, @Body(new ZodPipe(AnnouncementInput)) body: AnnouncementInput) {
    return this.courses.announce(id, body);
  }

  @Post(':id/enrollments')
  enroll(@Param('id', uuid) id: string, @Body(new ZodPipe(EnrollInput)) body: EnrollInput) {
    return this.courses.enroll(id, body);
  }
  @Delete(':id/enrollments/:userId')
  unenroll(@Param('id', uuid) id: string, @Param('userId', uuid) userId: string) {
    return this.courses.unenroll(id, userId);
  }
}
