import { Body, CanActivate, Controller, Delete, Get, HttpCode, HttpException, Inject, Injectable, Logger, NotFoundException, Param, ParseUUIDPipe, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { TutorAsk } from '@sc/schemas';
import { RateLimit } from '../common/rate-limit.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CONFIG, type Config } from '../config.js';
import { TutorService } from './tutor.service.js';

const uuid = new ParseUUIDPipe();

/** Every tutor route is gone while the AI Tutor is turned off (TUTOR). */
@Injectable()
export class TutorOnGuard implements CanActivate {
  constructor(@Inject(CONFIG) private readonly config: Config) {}
  canActivate(): boolean {
    if (!this.config.TUTOR) throw new NotFoundException('The AI Tutor is turned off');
    return true;
  }
}

/** AI Tutor: any member's own conversations, answered from their courses' materials. */
@Controller('tutor')
@UseGuards(TutorOnGuard)
export class TutorController {
  private readonly log = new Logger('Tutor');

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

  /**
   * The same question, answered as server-sent events: "delta" events carry the words as they are written,
   * then one "done" event carries what /tutor/ask returns (the saved answer, with its checked citations),
   * or an "error" event. Problems found before the model is called are ordinary HTTP errors.
   */
  @Post('ask/stream')
  @RateLimit('aiMinute', 'aiDay')
  async askStream(@Body(new ZodPipe(TutorAsk)) body: TutorAsk, @Res() res: Response) {
    const prep = await this.tutor.prepare(body);
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    try {
      // The answer is saved even if the student leaves before it ends.
      const result = await this.tutor.answer(prep, (text) => send('delta', { text }));
      send('done', result);
    } catch (e) {
      const http = e instanceof HttpException ? e : null;
      if (!http) this.log.error(`tutor stream failed: ${(e as Error).message}`);
      const r = http?.getResponse();
      const message = typeof r === 'object' && r && 'message' in r ? String((r as { message: unknown }).message) : (http?.message ?? 'The AI Tutor could not answer just now. Try again in a moment.');
      send('error', { status: http?.getStatus() ?? 500, message, code: typeof r === 'object' && r && 'code' in r ? (r as { code: string }).code : undefined });
    } finally {
      res.end();
    }
  }
}
