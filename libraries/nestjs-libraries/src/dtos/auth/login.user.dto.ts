import {
  IsDefined,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Provider } from '@prisma/client';

export class LoginUserDto {
  @IsString()
  @IsDefined()
  @ValidateIf((o) => !o.providerToken)
  @MinLength(3)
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
  email: string;

  datafast_visitor_id: string;

  // a team invitation token, like the `org` cookie
  @IsOptional()
  @IsString()
  org?: string;
}
