import {
  Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Patch, Post, Query,
  Res, BadRequestException,
} from '@nestjs/common';
import { Response } from 'express';
import { Channel, Tone } from './types';
import { GenerationService } from './generation/generation.service';

@Controller('api/write-outreach')
export class WriteOutreachController {
  constructor(private readonly generations: GenerationService) {}

  private userId(header?: string, bodyUserId?: string): string {
    // This utility currently has no authentication module. Supply x-user-id for local integration;
    // use a real authenticated identity before exposing it to the public internet.
    return (header || bodyUserId || 'local-user').trim();
  }

  @Post('generate')
  @HttpCode(HttpStatus.CREATED)
  generate(@Body() body: any, @Headers('x-user-id') headerUserId?: string) {
    return this.generations.generate({ ...body, userId: this.userId(headerUserId, body?.userId) });
  }

  @Post(':id/refine')
  refine(@Param('id') id: string, @Body() body: any, @Headers('x-user-id') userId?: string) {
    return this.generations.refine(id, this.userId(userId, body?.userId), body?.channel, body?.instruction);
  }

  @Post(':id/adjust-tone')
  adjustTone(@Param('id') id: string, @Body() body: any, @Headers('x-user-id') userId?: string) {
    return this.generations.adjustTone(id, this.userId(userId, body?.userId), body?.channel, body?.tone);
  }

  @Get('history')
  history(@Query() query: any, @Headers('x-user-id') userId?: string) {
    return this.generations.getHistory(this.userId(userId), query);
  }

  @Get('history/:id')
  detail(@Param('id') id: string, @Headers('x-user-id') userId?: string) {
    return this.generations.detail(id, this.userId(userId));
  }

  @Patch(':id/select')
  select(@Param('id') id: string, @Body() body: any, @Headers('x-user-id') userId?: string) {
    return this.generations.selectChannel(id, this.userId(userId, body?.userId), body?.selectedChannel);
  }

  @Get(':id/export')
  async export(
    @Param('id') id: string,
    @Query() query: any,
    @Headers('x-user-id') userId: string | undefined,
    @Res() response: Response,
  ) {
    const format = query.format || 'txt';
    if (format !== 'txt') throw new BadRequestException('Only txt export is supported');
    const result = await this.generations.export(id, this.userId(userId), query.scope || 'selected');
    response.setHeader('Content-Type', result.data.contentType);
    response.setHeader('Content-Disposition', `attachment; filename="${result.data.filename}"`);
    return response.send(result.data.content);
  }
}
