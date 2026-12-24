import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsObject,
  IsString,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

// How the AI writes for a customer (brand)
export interface BrandVoice {
  description: string;
  tone: string[];
  use: string[];
  avoid: string[];
  examples: string[];
  language: 'fr' | 'en' | null;
  emojis: 'none' | 'few' | 'many' | null;
}

export class BrandVoiceDto implements BrandVoice {
  @IsString()
  @MaxLength(1000)
  description: string;

  @IsArray()
  @ArrayMaxSize(6)
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  tone: string[];

  // words or phrases to use
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  use: string[];

  // words or phrases to avoid
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  avoid: string[];

  // posts that show the style, never copied
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(2000, { each: true })
  examples: string[];

  // null: the language of the text. Not a value of IsIn: the JSON schemas of the
  // agent tools are made from every rule, and an enum with null breaks them all
  @ValidateIf((o) => o.language !== null)
  @IsIn(['fr', 'en'])
  language: 'fr' | 'en' | null;

  // null: the AI decides
  @ValidateIf((o) => o.emojis !== null)
  @IsIn(['none', 'few', 'many'])
  emojis: 'none' | 'few' | 'many' | null;
}

// null removes the voice
export class CustomerVoiceDto {
  @ValidateIf((o) => o.voice !== null)
  @IsObject()
  @ValidateNested()
  @Type(() => BrandVoiceDto)
  voice: BrandVoiceDto | null;
}
