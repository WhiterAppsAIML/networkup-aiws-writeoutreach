import { Module } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { GeminiProviderAdapter } from './provider/gemini.provider';
import { GenerationService } from './generation/generation.service';
import { WriteOutreachController } from './write-outreach.controller';

@Module({
  controllers: [WriteOutreachController],
  providers: [DatabaseService, GeminiProviderAdapter, GenerationService],
  exports: [GenerationService, DatabaseService],
})
export class WriteOutreachModule {}
