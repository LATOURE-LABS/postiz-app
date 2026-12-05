import { IsBoolean, IsDefined } from 'class-validator';

export class ProviderAvailabilityDto {
  @IsBoolean()
  @IsDefined()
  enabled: boolean;
}
