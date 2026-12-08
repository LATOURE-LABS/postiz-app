import { IsIn, IsOptional } from 'class-validator';
import { emailLanguages } from '@gitroom/nestjs-libraries/emails/email.texts';

export class LanguageDto {
  // the language of the user's e-mails, empty for the instance default
  @IsOptional()
  @IsIn(emailLanguages)
  language?: string;
}
