import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export const aiTextActions = [
  'write',
  'rewrite',
  'shorten',
  'lengthen',
  'hashtags',
  'translate',
  'fix',
] as const;

export type AiTextAction = (typeof aiTextActions)[number];

export class AiTextDto {
  @IsIn(aiTextActions)
  action: AiTextAction;

  // the text of the post, plain or HTML from the editor; it can be left out
  // when an instruction is given (e.g. `write`)
  @ValidateIf((o) => !o.instruction || o.text !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(20000)
  text?: string;

  // the network the text is for (provider identifier), to fit its tone and length
  @IsOptional()
  @IsString()
  @MaxLength(100)
  provider?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  instruction?: string;

  // target language of `translate` (ISO 639-1, e.g. "en" or "pt-BR")
  @IsOptional()
  @Matches(/^[a-zA-Z]{2,3}(-[a-zA-Z]{2,4})?$/)
  language?: string;

  // the customer (brand) the text is for: its voice, when it has one, is
  // followed
  @IsOptional()
  @IsString()
  @MaxLength(100)
  customerId?: string;
}
