import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  AssessmentInput,
  AssessmentPatch,
  FixedEventInput,
  PlannerItemInput,
  PlannerItemPatch,
  PlannerSettingsInput,
  PlanQuery,
  StudyCourseInput,
  StudyCoursePatch,
  StudyTopicInput,
  StudyTopicPatch,
} from '@sc/schemas';
import { ZodPipe } from '../common/zod.pipe.js';
import { PlannerService } from './planner.service.js';

const uuid = new ParseUUIDPipe();

/**
 * My Planner: any member's own study plan in the current university (X-University-Id).
 * Row-level security keeps each student's rows to that student, so no role check is needed;
 * the routes that change the plan's inputs return after the plan has been rebuilt.
 */
@Controller('planner')
export class PlannerController {
  constructor(private readonly planner: PlannerService) {}

  @Get()
  view(@Query(new ZodPipe(PlanQuery)) q: PlanQuery) {
    return this.planner.view(q);
  }

  @Post('replan')
  @HttpCode(200)
  replan() {
    return this.planner.replanNow();
  }

  @Patch('settings')
  settings(@Body(new ZodPipe(PlannerSettingsInput)) body: PlannerSettingsInput) {
    return this.planner.updateSettings(body);
  }

  @Post('items')
  addItem(@Body(new ZodPipe(PlannerItemInput)) body: PlannerItemInput) {
    return this.planner.addItem(body);
  }

  @Patch('items/:id')
  updateItem(@Param('id', uuid) id: string, @Body(new ZodPipe(PlannerItemPatch)) body: PlannerItemPatch) {
    return this.planner.updateItem(id, body);
  }

  @Delete('items/:id')
  removeItem(@Param('id', uuid) id: string) {
    return this.planner.removeItem(id);
  }

  @Get('courses')
  courses() {
    return this.planner.courses();
  }

  @Post('courses')
  addCourse(@Body(new ZodPipe(StudyCourseInput)) body: StudyCourseInput) {
    return this.planner.addCourse(body);
  }

  @Patch('courses/:id')
  updateCourse(@Param('id', uuid) id: string, @Body(new ZodPipe(StudyCoursePatch)) body: StudyCoursePatch) {
    return this.planner.updateCourse(id, body);
  }

  @Delete('courses/:id')
  removeCourse(@Param('id', uuid) id: string) {
    return this.planner.removeCourse(id);
  }

  @Post('courses/:id/topics')
  addTopic(@Param('id', uuid) id: string, @Body(new ZodPipe(StudyTopicInput)) body: StudyTopicInput) {
    return this.planner.addTopic(id, body);
  }

  @Patch('topics/:id')
  updateTopic(@Param('id', uuid) id: string, @Body(new ZodPipe(StudyTopicPatch)) body: StudyTopicPatch) {
    return this.planner.updateTopic(id, body);
  }

  @Delete('topics/:id')
  removeTopic(@Param('id', uuid) id: string) {
    return this.planner.removeTopic(id);
  }

  @Get('assessments')
  assessments() {
    return this.planner.assessments();
  }

  @Post('assessments')
  addAssessment(@Body(new ZodPipe(AssessmentInput)) body: AssessmentInput) {
    return this.planner.addAssessment(body);
  }

  @Patch('assessments/:id')
  updateAssessment(@Param('id', uuid) id: string, @Body(new ZodPipe(AssessmentPatch)) body: AssessmentPatch) {
    return this.planner.updateAssessment(id, body);
  }

  @Delete('assessments/:id')
  removeAssessment(@Param('id', uuid) id: string) {
    return this.planner.removeAssessment(id);
  }

  @Get('fixed-events')
  fixedEvents() {
    return this.planner.fixedEvents();
  }

  @Post('fixed-events')
  addFixedEvent(@Body(new ZodPipe(FixedEventInput)) body: FixedEventInput) {
    return this.planner.addFixedEvent(body);
  }

  @Delete('fixed-events/:id')
  removeFixedEvent(@Param('id', uuid) id: string) {
    return this.planner.removeFixedEvent(id);
  }
}
