import { NestFactory } from '@nestjs/core';
import { AppModule, configure } from './app.module.js';

const app = configure(await NestFactory.create(AppModule));
await app.listen(process.env.PORT ?? 3001, '0.0.0.0'); // 0.0.0.0: reachable by the ESP32 on the LAN
