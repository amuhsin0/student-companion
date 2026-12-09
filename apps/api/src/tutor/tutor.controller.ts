import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { TutorAsk } from '@sc/schemas';
import { RateLimit } from '../common/rate-limit.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { TutorService } from './tutor.service.js';

const uuid = new ParseUUIDPipe();

/** AI Tutor: any member's own conversations, answered from their courses' materials. */
@Controller('tutor')
export class TutorController {
  constructor(private readonly tutor: TutorService) {}

  @Get('status')
  status() {
    return this.tutor.status();
  }

  @Get('threads')
  threads() {
    return this.tutor.threads();
  }

  @Get('threads/:id')
  thread(@Param('id', uuid) id: string) {
    return this.tutor.thread(id);
  }

  @Delete('threads/:id')
  remove(@Param('id', uuid) id: string) {
    return this.tutor.removeThread(id);
  }

  @Post('ask')
  @RateLimit('aiMinute', 'aiDay')
  @HttpCode(200)
  ask(@Body(new ZodPipe(TutorAsk)) body: TutorAsk) {
    return this.tutor.ask(body);
  }
}
