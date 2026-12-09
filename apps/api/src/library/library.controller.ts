import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  CardQuery,
  FlashcardImport,
  FlashcardInput,
  FlashcardPatch,
  MistakeInput,
  MistakePatch,
  MistakeQuery,
  NoteInput,
  NotePatch,
  QuizAttemptInput,
  QuizInput,
  ReviewInput,
} from '@sc/schemas';
import { ZodPipe } from '../common/zod.pipe.js';
import { LibraryService } from './library.service.js';

const uuid = new ParseUUIDPipe();

/** Study Library: any member's own notes, flashcards, quizzes and mistakes in the current university. */
@Controller('library')
export class LibraryController {
  constructor(private readonly lib: LibraryService) {}

  @Get()
  summary() {
    return this.lib.summary();
  }

  @Get('notes')
  notes() {
    return this.lib.notes();
  }
  @Get('notes/:id')
  note(@Param('id', uuid) id: string) {
    return this.lib.note(id);
  }
  @Post('notes')
  addNote(@Body(new ZodPipe(NoteInput)) body: NoteInput) {
    return this.lib.addNote(body);
  }
  @Patch('notes/:id')
  updateNote(@Param('id', uuid) id: string, @Body(new ZodPipe(NotePatch)) body: NotePatch) {
    return this.lib.updateNote(id, body);
  }
  @Delete('notes/:id')
  removeNote(@Param('id', uuid) id: string) {
    return this.lib.removeNote(id);
  }

  @Get('cards')
  cards(@Query(new ZodPipe(CardQuery)) q: CardQuery) {
    return this.lib.cards(q);
  }
  @Post('cards')
  addCard(@Body(new ZodPipe(FlashcardInput)) body: FlashcardInput) {
    return this.lib.addCard(body);
  }
  @Post('cards/import')
  importCards(@Body(new ZodPipe(FlashcardImport)) body: FlashcardImport) {
    return this.lib.importCards(body);
  }
  @Patch('cards/:id')
  updateCard(@Param('id', uuid) id: string, @Body(new ZodPipe(FlashcardPatch)) body: FlashcardPatch) {
    return this.lib.updateCard(id, body);
  }
  @Delete('cards/:id')
  removeCard(@Param('id', uuid) id: string) {
    return this.lib.removeCard(id);
  }
  @Post('cards/:id/review')
  @HttpCode(200)
  review(@Param('id', uuid) id: string, @Body(new ZodPipe(ReviewInput)) body: ReviewInput) {
    return this.lib.reviewCard(id, body);
  }

  @Get('quizzes')
  quizzes() {
    return this.lib.quizzes();
  }
  @Get('quizzes/:id')
  quiz(@Param('id', uuid) id: string) {
    return this.lib.quiz(id);
  }
  @Post('quizzes')
  addQuiz(@Body(new ZodPipe(QuizInput)) body: QuizInput) {
    return this.lib.addQuiz(body);
  }
  @Put('quizzes/:id')
  replaceQuiz(@Param('id', uuid) id: string, @Body(new ZodPipe(QuizInput)) body: QuizInput) {
    return this.lib.replaceQuiz(id, body);
  }
  @Delete('quizzes/:id')
  removeQuiz(@Param('id', uuid) id: string) {
    return this.lib.removeQuiz(id);
  }
  @Post('quizzes/:id/attempts')
  @HttpCode(200)
  attempt(@Param('id', uuid) id: string, @Body(new ZodPipe(QuizAttemptInput)) body: QuizAttemptInput) {
    return this.lib.attempt(id, body);
  }

  @Get('mistakes')
  mistakes(@Query(new ZodPipe(MistakeQuery)) q: MistakeQuery) {
    return this.lib.mistakes(q);
  }
  @Post('mistakes')
  addMistake(@Body(new ZodPipe(MistakeInput)) body: MistakeInput) {
    return this.lib.addMistake(body);
  }
  @Patch('mistakes/:id')
  updateMistake(@Param('id', uuid) id: string, @Body(new ZodPipe(MistakePatch)) body: MistakePatch) {
    return this.lib.updateMistake(id, body);
  }
  @Delete('mistakes/:id')
  removeMistake(@Param('id', uuid) id: string) {
    return this.lib.removeMistake(id);
  }
}
