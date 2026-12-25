import { Controller, Get } from '@nestjs/common';
import { SearchService } from './search.service.js';

/** What the app's search looks through, for any member of the current university. */
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get()
  index() {
    return this.search.index();
  }
}
