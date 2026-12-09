import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { als } from './request-context.js';

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction) {
    als.run({ ip: req.ip, userAgent: req.get('user-agent')?.slice(0, 300) }, () => next());
  }
}
