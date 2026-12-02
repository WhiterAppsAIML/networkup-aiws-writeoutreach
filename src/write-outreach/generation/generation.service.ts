import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../../database/database.service';
import {
  ActionType, Channel, Tone, GenerateInput, EmailContent, LinkedInContent,
  PaginationParams, MessageRevision,
} from '../types';
import { buildUserPrompt, buildRefinementPrompt, validateGenerationResponse } from '../prompt/prompt-builder.service';
import { recommendChannel } from '../recommendation.service';
import { GeminiProviderAdapter } from '../provider/gemini.provider';

@Injectable()
export class GenerationService {
  constructor(private readonly db: DatabaseService, private readonly ai: GeminiProviderAdapter) {}

  private validateInput(input: GenerateInput): void {
    for (const field of ['leadName', 'company', 'role', 'valueProposition'] as const) {
      if (typeof input[field] !== 'string' || !input[field].trim()) throw new BadRequestException(`${field} is required`);
    }
    if (input.tone && !Object.values(Tone).includes(input.tone)) throw new BadRequestException('Unsupported tone');
  }

  private async latestContent(generationId: string, channel: Channel): Promise<any> {
    const rows = await this.db.query(
      'SELECT content FROM outreach_message_revisions WHERE generation_id = ? AND channel = ? ORDER BY version_number DESC LIMIT 1',
      [generationId, channel],
    );
    if (!rows.length) return null;
    return typeof rows[0].content === 'string' ? JSON.parse(rows[0].content) : rows[0].content;
  }

  async generate(input: GenerateInput & { userId?: string }): Promise<any> {
    this.validateInput(input);
    const tone = input.tone || Tone.ProfessionalAndDirect;
    const prompt = buildUserPrompt(input.leadName, input.company, input.role, input.valueProposition, tone, Channel.Email);
    let response;
    try { response = await this.ai.generate(prompt); }
    catch (error) { throw new ServiceUnavailableException(`AI generation failed: ${(error as Error).message}`); }
    if (!validateGenerationResponse(response)) throw new ServiceUnavailableException('AI returned an invalid response');

    const recommendedChannel = await recommendChannel(
      response.email.body, response.linkedin.message,
      { leadName: input.leadName, company: input.company, role: input.role }, tone,
    );
    const generationId = randomUUID();
    const userId = input.userId || 'local-user';
    const createdAt = new Date();
    await this.db.transaction(async trx => {
      await trx.query(
        `INSERT INTO outreach_generations
         (id,user_id,lead_name,company,role,value_proposition,initial_tone,recommended_channel,selected_channel)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [generationId, userId, input.leadName.trim(), input.company.trim(), input.role.trim(), input.valueProposition.trim(), tone, recommendedChannel, recommendedChannel],
      );
      await this.insertRevision(trx, generationId, Channel.Email, tone, response.email, ActionType.Generated);
      await this.insertRevision(trx, generationId, Channel.LinkedIn, tone, response.linkedin, ActionType.Generated);
    });
    return { success: true, data: { generationId, ...response, recommendedChannel, selectedChannel: recommendedChannel, createdAt } };
  }

  private async insertRevision(db: any, generationId: string, channel: Channel, tone: Tone, content: any, action: ActionType): Promise<number> {
    const current = await db.query(
      'SELECT COALESCE(MAX(version_number),0) AS version FROM outreach_message_revisions WHERE generation_id = ? AND channel = ?',
      [generationId, channel],
    );
    const version = Number(current[0].version) + 1;
    await db.query(
      'INSERT INTO outreach_message_revisions (id,generation_id,channel,version_number,tone,content,action_type) VALUES (?,?,?,?,?,?,?)',
      [randomUUID(), generationId, channel, version, tone, JSON.stringify(content), action],
    );
    return version;
  }

  private async ownedGeneration(id: string, userId: string): Promise<any> {
    const rows = await this.db.query('SELECT * FROM outreach_generations WHERE id = ? AND user_id = ?', [id, userId]);
    if (!rows.length) throw new NotFoundException('Generation not found');
    return rows[0];
  }

  async refine(id: string, userId: string, channel: Channel, instruction: string): Promise<any> {
    if (!Object.values(Channel).includes(channel)) throw new BadRequestException('channel must be email or linkedin');
    if (!instruction?.trim()) throw new BadRequestException('instruction is required');
    const gen = await this.ownedGeneration(id, userId);
    const original = await this.latestContent(id, channel);
    if (!original) throw new NotFoundException('Message content not found');
    const currentText = channel === Channel.Email ? `Subject: ${original.subject}\n${original.body}` : original.message;
    const prompt = buildRefinementPrompt(currentText, channel, instruction, gen.lead_name, gen.company, gen.role, gen.value_proposition, gen.initial_tone as Tone);
    let refined: string;
    try { refined = await this.ai.generateText(prompt); }
    catch (error) { throw new ServiceUnavailableException(`AI refinement failed: ${(error as Error).message}`); }
    let content: any;
    if (channel === Channel.Email) {
      const subject = refined.match(/^Subject:\s*(.+)$/im)?.[1]?.trim() || original.subject;
      const body = refined.replace(/^Subject:\s*.+\n?/im, '').trim();
      content = { subject, body, descriptor: original.descriptor };
    } else content = { message: refined, descriptor: original.descriptor };
    const versionNumber = await this.insertRevision(this.db, id, channel, gen.initial_tone as Tone, content, ActionType.Refined);
    return { success: true, data: { generationId: id, channel, content, tone: gen.initial_tone, actionType: ActionType.Refined, versionNumber, createdAt: new Date() } };
  }

  async adjustTone(id: string, userId: string, channel: Channel, tone: Tone): Promise<any> {
    if (!Object.values(Channel).includes(channel)) throw new BadRequestException('channel must be email or linkedin');
    if (!Object.values(Tone).includes(tone)) throw new BadRequestException('Unsupported tone');
    const gen = await this.ownedGeneration(id, userId);
    const prompt = buildUserPrompt(gen.lead_name, gen.company, gen.role, gen.value_proposition, tone, channel);
    let generated: any;
    try { generated = await this.ai.generate(prompt); }
    catch (error) { throw new ServiceUnavailableException(`AI tone adjustment failed: ${(error as Error).message}`); }
    const content = channel === Channel.Email ? generated.email : generated.linkedin;
    const versionNumber = await this.insertRevision(this.db, id, channel, tone, content, ActionType.ToneAdjusted);
    return { success: true, data: { generationId: id, channel, content, tone, selectedChannel: gen.selected_channel, otherChannelContent: await this.latestContent(id, channel === Channel.Email ? Channel.LinkedIn : Channel.Email), versionNumber, createdAt: new Date() } };
  }

  async getHistory(userId: string, params: PaginationParams = {}): Promise<any> {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 20));
    const conditions = ['user_id = ?'];
    const values: any[] = [userId];
    if (params.filterCompany) { conditions.push('company LIKE ?'); values.push(`%${params.filterCompany}%`); }
    if (params.filterLeadName) { conditions.push('lead_name LIKE ?'); values.push(`%${params.filterLeadName}%`); }
    const where = conditions.join(' AND ');
    const count = await this.db.query(`SELECT COUNT(*) AS total FROM outreach_generations WHERE ${where}`, values);
    const total = Number(count[0].total);
    const items = await this.db.query(
      `SELECT id,lead_name,company,initial_tone,recommended_channel,selected_channel,created_at FROM outreach_generations WHERE ${where} ORDER BY created_at ${params.sortOrder === 'ASC' ? 'ASC' : 'DESC'} LIMIT ? OFFSET ?`,
      [...values, limit, (page - 1) * limit],
    );
    const lastPage = Math.ceil(total / limit);
    return { success: true, data: { items: items.map((x: any) => ({ id: x.id, leadName: x.lead_name, company: x.company, initialTone: x.initial_tone, recommendedChannel: x.recommended_channel, selectedChannel: x.selected_channel, createdAt: x.created_at })), total, page, lastPage, hasMore: page < lastPage } };
  }

  async detail(id: string, userId: string): Promise<any> {
    const gen = await this.ownedGeneration(id, userId);
    return { success: true, data: { id: gen.id, leadName: gen.lead_name, company: gen.company, role: gen.role, valueProposition: gen.value_proposition, initialTone: gen.initial_tone, recommendedChannel: gen.recommended_channel, selectedChannel: gen.selected_channel, email: await this.latestContent(id, Channel.Email), linkedin: await this.latestContent(id, Channel.LinkedIn), createdAt: gen.created_at, updatedAt: gen.updated_at } };
  }

  async selectChannel(id: string, userId: string, channel: Channel): Promise<any> {
    if (!Object.values(Channel).includes(channel)) throw new BadRequestException('selectedChannel must be email or linkedin');
    await this.ownedGeneration(id, userId);
    await this.db.query('UPDATE outreach_generations SET selected_channel = ? WHERE id = ? AND user_id = ?', [channel, id, userId]);
    return { success: true, data: { generationId: id, selectedChannel: channel } };
  }

  async export(id: string, userId: string, scope: string): Promise<any> {
    const gen = await this.ownedGeneration(id, userId);
    const email = await this.latestContent(id, Channel.Email);
    const linkedin = await this.latestContent(id, Channel.LinkedIn);
    const selected = gen.selected_channel as Channel | null;
    const parts: string[] = [];
    if (scope === 'both') {
      if (email) parts.push(`=== EMAIL ===\nSubject: ${email.subject}\n\n${email.body}`);
      if (linkedin) parts.push(`=== LINKEDIN ===\n${linkedin.message}`);
    } else {
      const content = selected === Channel.LinkedIn ? linkedin : email;
      if (!content) throw new NotFoundException('Selected message not found');
      parts.push(selected === Channel.LinkedIn ? content.message : `Subject: ${content.subject}\n\n${content.body}`);
    }
    const filename = `write-outreach-${id}.txt`;
    return { success: true, data: { content: parts.join('\n\n'), contentType: 'text/plain; charset=utf-8', filename } };
  }

  async revisions(id: string, userId: string): Promise<MessageRevision[]> {
    await this.ownedGeneration(id, userId);
    const rows = await this.db.query('SELECT * FROM outreach_message_revisions WHERE generation_id = ? ORDER BY created_at ASC', [id]);
    return rows.map((r: any) => ({ id: r.id, generationId: r.generation_id, channel: r.channel, versionNumber: r.version_number, tone: r.tone, content: typeof r.content === 'string' ? JSON.parse(r.content) : r.content, actionType: r.action_type, createdAt: r.created_at }));
  }
}
