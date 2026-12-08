import {
  IsBoolean,
  IsDefined,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Provider } from '@prisma/client';
import { emailLanguages } from '@gitroom/nestjs-libraries/emails/email.texts';

export class CreateOrgUserDto {
  // a new password: 8 to 64 characters (signing in accepts older, shorter ones)
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  @IsDefined()
  @ValidateIf((o) => !o.providerToken)
  password: string;

  @IsIn([
    'LOCAL',
    'GITHUB',
    'GOOGLE',
    'APPLE',
    'FARCASTER',
    'WALLET',
    'GENERIC',
  ])
  @IsDefined()
  provider: Provider;

  @IsString()
  @IsDefined()
  @ValidateIf((o) => !o.password)
  providerToken: string;

  @IsEmail()
  @IsDefined()
  @ValidateIf((o) => !o.providerToken)
  email: string;

  // the organization made for the account; it can be left out with a team
  // invitation, the account then only joins the inviting organization
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(128)
  company?: string;

  // a team invitation token, like the `org` cookie
  @IsOptional()
  @IsString()
  org?: string;

  // language of the account's e-mails, from the Accept-Language header
  // when not given
  @IsOptional()
  @IsIn(emailLanguages)
  language?: string;

  datafast_visitor_id: string;

  // Click ids of attribution tools (LeadJourney, ...) by the URL parameter
  // the app kept them from, checked by AttributionService
  attribution?: Record<string, string>;

  // Sent by the web app when it runs the ads pixels (the mobile app doesn't):
  // the sign-up goes to the platforms from the server, where the email is
  // known, and the response gives the browser pixels the same event id
  @IsOptional()
  @IsBoolean()
  trackSignup?: boolean;
}
