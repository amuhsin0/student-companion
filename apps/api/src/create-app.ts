import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { webOrigins, type Config } from './config.js';

export async function createApp(config: Config): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.forRoot(config), {
    logger: config.NODE_ENV === 'test' && !process.env.TEST_LOGS ? false : ['error', 'warn', 'log'],
  });
  app.use(helmet());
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
