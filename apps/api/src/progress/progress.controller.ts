import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ProgressService } from './progress.service.js';

export const MAX_WEEKS = 26;

/** My Progress: any member's own study history in the current university. */
@Controller('progress')
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}

  /** `?weeks=` from 1 to 26, default 8. Weeks start on Monday in the student's time zone. */
  @Get()
  get(@Query('weeks') weeks?: string) {
    const n = weeks === undefined ? 8 : Number(weeks);
    if (!Number.isInteger(n) || n < 1 || n > MAX_WEEKS) throw new BadRequestException(`weeks must be a whole number from 1 to ${MAX_WEEKS}`);
    return this.progress.progress(n);
  }
}
