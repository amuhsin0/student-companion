import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { NotificationPrefsInput, NotificationQuery } from '@sc/schemas';
import { ZodPipe } from '../common/zod.pipe.js';
import { NotificationsService } from './notifications.service.js';

const uuid = new ParseUUIDPipe();

/** Notifications: any member's own, in the current university. */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly n: NotificationsService) {}

  @Get()
  list(@Query(new ZodPipe(NotificationQuery)) q: NotificationQuery) {
    return this.n.list(q);
  }

  @Get('count')
  count() {
    return this.n.count();
  }

  @Get('preferences')
  prefs() {
    return this.n.prefs();
  }
  @Put('preferences')
  setPrefs(@Body(new ZodPipe(NotificationPrefsInput)) body: NotificationPrefsInput) {
    return this.n.setPrefs(body);
  }

  @Post('read-all')
  @HttpCode(200)
  readAll() {
    return this.n.readAll();
  }

  @Post(':id/read')
  @HttpCode(200)
  read(@Param('id', uuid) id: string) {
    return this.n.read(id, true);
  }
  @Post(':id/unread')
  @HttpCode(200)
  unread(@Param('id', uuid) id: string) {
    return this.n.read(id, false);
  }

  @Delete(':id')
  remove(@Param('id', uuid) id: string) {
    return this.n.remove(id);
  }
}
