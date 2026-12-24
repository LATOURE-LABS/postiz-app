import 'reflect-metadata';
import { readdirSync } from 'fs';
import { join } from 'path';
import { validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { describe, expect, it } from 'vitest';
import { getValidationSchemas } from '@gitroom/nestjs-libraries/chat/validation.schemas.helper';
import { BrandVoiceDto } from '@gitroom/nestjs-libraries/dtos/integrations/customer.voice.dto';

const dtos = join(__dirname, '../dtos');

describe('schemas of the agent tools', () => {
  // One rule that cannot be turned into a schema breaks the tool for every network
  it('can be made from the rules of every DTO', async () => {
    const files = readdirSync(dtos, { recursive: true, encoding: 'utf8' }).filter(
      (file) => file.endsWith('.dto.ts')
    );
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) {
      await import(join(dtos, file));
    }
    expect(getValidationSchemas()).toHaveProperty('FacebookDto');
  }, 60_000);

  it('still lets a brand voice leave the language and the emojis to the AI', () => {
    const problems = (voice: object) =>
      validateSync(plainToInstance(BrandVoiceDto, voice))
        .map((error) => error.property)
        .filter((property) => ['language', 'emojis'].includes(property));
    expect(problems({ language: null, emojis: null })).toEqual([]);
    expect(problems({ language: 'fr', emojis: 'few' })).toEqual([]);
    expect(problems({ language: 'de', emojis: 'all' })).toEqual([
      'language',
      'emojis',
    ]);
    expect(problems({})).toEqual(['language', 'emojis']);
  });
});
