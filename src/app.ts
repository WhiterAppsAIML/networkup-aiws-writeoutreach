import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { Module, Controller, Get } from '@nestjs/common';
import { WriteOutreachModule } from './write-outreach/write-outreach.module';

@Controller()
class HealthController {
  @Get('health')
  health() { return { status: 'ok', service: 'write-outreach' }; }
}

@Module({ imports: [WriteOutreachModule], controllers: [HealthController] })
class AppModule {}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { cors: { origin: process.env.CORS_ORIGIN?.split(',') || false } });
  app.setGlobalPrefix('');
  const port = Number(process.env.PORT || 3000);
  await app.listen(port, '0.0.0.0');
  console.log(`Write Outreach API listening on port ${port}`);
}

bootstrap().catch(error => {
  console.error('Failed to start Write Outreach API:', error);
  process.exit(1);
});
