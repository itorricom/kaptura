import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { json, urlencoded } from 'express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.enableCors({
    origin: true,
    credentials: true,
  });

  app.use(json({ limit: '50mb' }));
  app.use(urlencoded({ extended: true, limit: '50mb' }));

  app.setGlobalPrefix('api');

  const port = process.env.PORT ? Number(process.env.PORT) : 3456;
  await app.listen(port, '127.0.0.1');
  console.log(`[Kaptura API] Running on http://127.0.0.1:${port}/api`);
}

bootstrap();
