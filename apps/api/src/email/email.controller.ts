import { BadRequestException, Body, Controller, Get, HttpCode, Post, Query, Redirect } from '@nestjs/common';
import { NoTenant, Public } from '../auth/decorators.js';
import { RateLimit } from '../common/rate-limit.js';
import { EmailService } from './email.service.js';

/**
 * "Stop these emails", without signing in: from the page the link in every email opens, and from mail apps' own
 * unsubscribe button (RFC 8058 one-click, which posts to the address in the email's List-Unsubscribe header).
 * The link carries the person's id and a signature only this server can make.
 */
@Controller('email')
export class EmailController {
  constructor(private readonly email: EmailService) {}

  @Public()
  @NoTenant()
  @RateLimit('emailOff')
  @Post('unsubscribe')
  @HttpCode(200)
  async unsubscribe(@Query('u') qu?: string, @Query('t') qt?: string, @Body() body?: { u?: unknown; t?: unknown }) {
    const u = typeof body?.u === 'string' ? body.u : qu;
    const t = typeof body?.t === 'string' ? body.t : qt;
    if (!this.email.checkToken(u, t)) throw new BadRequestException({ code: 'bad_link', message: 'This link is not valid.' });
    await this.email.unsubscribe(u);
    return { ok: true };
  }

  /** Someone who opens the one-click address in a browser gets the page instead. */
  @Public()
  @NoTenant()
  @Get('unsubscribe')
  @Redirect()
  page(@Query('u') u?: string, @Query('t') t?: string) {
    if (!this.email.checkToken(u, t)) throw new BadRequestException({ code: 'bad_link', message: 'This link is not valid.' });
    return { url: this.email.stopLinks(u.toLowerCase()).page, statusCode: 302 };
  }
}
