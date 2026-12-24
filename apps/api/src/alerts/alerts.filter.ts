import { ArgumentsHost, Catch, HttpException } from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost } from '@nestjs/core';
import type { Request } from 'express';
import { AlertsService } from './alerts.service.js';
import { describe } from './clean.js';

/** What the answer's status will be. Errors that carry one are answers (such as a body that is too large); the rest are 500. */
function statusOf(e: unknown): number {
  if (e instanceof HttpException) return e.getStatus();
  const status = (e as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' && status >= 400 ? status : 500;
}

/** Answers errors as Nest always does, and notes the ones nobody expected. 503 is the API's own "not right now". */
@Catch()
export class AlertsFilter extends BaseExceptionFilter {
  constructor(host: HttpAdapterHost, private readonly alerts: AlertsService) {
    super(host.httpAdapter);
  }

  override catch(e: unknown, host: ArgumentsHost) {
    const status = statusOf(e);
    const req = host.switchToHttp().getRequest<Request>();
    // The connection broke before all of it arrived, such as a phone losing signal halfway through an upload: nobody's fault.
    const brokenOff = req.destroyed && !req.complete;
    if (status >= 500 && status !== 503 && !brokenOff) {
      // The route as written ("/planner/topics/:id"), not the address with the ids in it.
      const route = (req.route as { path?: unknown } | undefined)?.path;
      this.alerts.record(describe('server', e, `${req.method} ${typeof route === 'string' ? route : req.path}`));
    }
    super.catch(e, host);
  }
}
