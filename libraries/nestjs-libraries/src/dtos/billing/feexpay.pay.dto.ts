import {
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import { FEEXPAY_CHANNELS } from '@gitroom/nestjs-libraries/services/payment/feexpay/feexpay.channels';

export class FeexpayPayDto {
  // 'card' or a Mobile Money channel id
  @IsIn(['card', ...FEEXPAY_CHANNELS.map((c) => c.id)])
  method: string;

  @IsString()
  @Matches(/^[+\d\s().-]{6,25}$/)
  phoneNumber: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9]{3,12}$/)
  otp?: string;

  // card only
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(12)
  zip?: string;

  @IsOptional()
  @IsString()
  @Length(2, 2)
  country?: string;
}
