import { IsDefined, IsIn, IsInt, Max, Min } from 'class-validator';
import { offeredTiers } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';

export class AdminExtendTrialDto {
  @IsInt()
  @Min(1)
  @Max(365)
  @IsDefined()
  days: number;
}

export class AdminSetPlanDto {
  @IsIn(offeredTiers)
  @IsDefined()
  tier: string;

  // a plan given by hand always ends
  @IsInt()
  @Min(1)
  @Max(12)
  @IsDefined()
  months: number;
}
