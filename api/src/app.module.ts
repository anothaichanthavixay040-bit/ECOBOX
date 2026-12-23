import { INestApplication, Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdminController } from './admin.controller.js';
import { AccountController } from './account.controller.js';
import { Alerts } from './alerts.js';
import { CollectorController } from './collector.controller.js';
import { DeviceController } from './device.controller.js';
import { PublicController } from './public.controller.js';

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }])],
  controllers: [PublicController, DeviceController, AdminController, AccountController, CollectorController],
  providers: [Alerts], // staff Telegram alerts, checked every minute
})
export class AppModule {}

/** Shared by main.ts and the e2e test. */
export function configure(app: INestApplication) {
  app.setGlobalPrefix('api'); // same paths the ESP32 firmware already calls
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  return app;
}
