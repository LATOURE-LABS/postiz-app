import { IsDefined, IsInt, IsNumber, IsString, Max, Min } from 'class-validator';

export class AiSettingsDto {
  @IsString()
  @IsDefined()
  model: string;

  @IsNumber()
  @Min(0.0001)
  @Max(100)
  usdPerCredit: number;

  @IsInt()
  @Min(0)
  creditsStandard: number;

  @IsInt()
  @Min(0)
  creditsPro: number;

  @IsInt()
  @Min(0)
  creditsUltimate: number;

  @IsInt()
  @Min(0)
  creditsTrial: number;

  @IsNumber()
  @Min(0)
  imageCostUsd: number;
}
