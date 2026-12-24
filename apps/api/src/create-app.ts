import 'reflect-metadata';
import { INestApplication, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AlertingLogger, AlertsService } from './alerts/alerts.service.js';
import { AppModule } from './app.module.js';
import { webOrigins, type Config } from './config.js';

export async function createApp(config: Config): Promise<INestApplication> {
  const levels: LogLevel[] = config.NODE_ENV === 'test' && !process.env.TEST_LOGS ? [] : ['error', 'warn', 'log'];
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), { logger: levels.length ? levels : false });
  app.useLogger(new AlertingLogger(app.get(AlertsService), levels));
  app.use(helmet());
  // Online, only the website may call the API: it adds PROXY_SECRET to what it passes through. Render's health check comes
  // straight to /health. Without this, anyone could call the API's own address and fake X-Forwarded-For to dodge rate limits.
  if (config.PROXY_SECRET) {
    const expected = Buffer.from(config.PROXY_SECRET);
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.path === '/health') return next();
      const got = Buffer.from(req.get('x-proxy-secret') ?? '');
      if (got.length === expected.length && timingSafeEqual(got, expected)) {
        // The website names the visitor's address (it reads it from its own host, which a visitor cannot fake), so rate
        // limits and audit entries see the visitor however many hops lie between the website and the API.
        const visitor = req.get('x-client-ip')?.trim();
        if (visitor && /^[0-9a-fA-F:.]{2,45}$/.test(visitor)) Object.defineProperty(req, 'ip', { value: visitor, configurable: true });
        return next();
      }
      res.status(403).json({ statusCode: 403, message: 'Use the website.' });
    });
  }
  // The usual limit is 100 KB, less than a long note: 200,000 characters of Arabic or Kurdish are 400 KB, and a big quiz can be more.
  app.useBodyParser('json', { limit: '2mb' });
  // Behind proxies, trust their X-Forwarded-For entries so rate limits and audit entries see the visitor's address.
  if (config.NODE_ENV === 'production') app.getHttpAdapter().getInstance().set('trust proxy', config.TRUST_PROXY);
  app.enableCors({
    origin: webOrigins(config),
    credentials: true,
    allowedHeaders: ['authorization', 'content-type', 'x-university-id'],
    // So the web app can read how long to wait after a 429.
    exposedHeaders: ['retry-after'],
  });
  app.enableShutdownHooks();
  return app;
}
