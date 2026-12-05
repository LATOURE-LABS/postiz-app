import { IsDateString, IsIn, IsOptional } from 'class-validator';

// The plan an external billing service sets for an organization
export class ExternalPlanDto {
  @IsIn(['STANDARD', 'PRO', 'TEAM', 'ULTIMATE'])
  tier: 'STANDARD' | 'PRO' | 'TEAM' | 'ULTIMATE';

  @IsIn(['MONTHLY', 'YEARLY'])
  period: 'MONTHLY' | 'YEARLY';

  // end of the paid period, shown as the plan's end date; the plan is not
  // removed at that date by the app, the service removes it
  @IsOptional()
  @IsDateString()
  endsAt?: string;
}
