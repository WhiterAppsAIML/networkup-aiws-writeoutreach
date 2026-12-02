import { Injectable } from '@nestjs/common';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { GenerationResponse } from '../types';
import { validateGenerationResponse } from '../prompt/prompt-builder.service';

@Injectable()
export class GeminiProviderAdapter {
  private readonly jsonModel: any;
  private readonly textModel: any;
  private lastRequestAt = 0;

  constructor() {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY is required');
    const client = new GoogleGenerativeAI(key);
    const modelName = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
    this.jsonModel = client.getGenerativeModel({
      model: modelName,
      generationConfig: { temperature: 0.3, maxOutputTokens: 1800, responseMimeType: 'application/json' },
    });
    this.textModel = client.getGenerativeModel({
      model: modelName,
      generationConfig: { temperature: 0.3, maxOutputTokens: 1800 },
    });
  }

  private async call(prompt: string, jsonMode = false): Promise<string> {
    const elapsed = Date.now() - this.lastRequestAt;
    if (elapsed < 4000) await new Promise(resolve => setTimeout(resolve, 4000 - elapsed));
    this.lastRequestAt = Date.now();
    const result = await (jsonMode ? this.jsonModel : this.textModel).generateContent(prompt);
    return result.response.text().trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  }

  async generate(prompt: string): Promise<GenerationResponse> {
    const raw = await this.call(prompt, true);
    let parsed: unknown;
    try { parsed = JSON.parse(raw); }
    catch {
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) throw new Error('Gemini returned invalid JSON');
      parsed = JSON.parse(match[0]);
    }
    if (!validateGenerationResponse(parsed)) throw new Error('Gemini response did not match the expected outreach schema');
    return parsed as GenerationResponse;
  }

  async generateText(prompt: string): Promise<string> {
    return this.call(prompt);
  }
}
