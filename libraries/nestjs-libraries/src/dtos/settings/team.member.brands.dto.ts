import {
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsIn,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class BrandAccessDto {
  @IsString()
  @MaxLength(100)
  customerId: string;

  @IsIn(['publish', 'draft'])
  level: 'publish' | 'draft';
}

// the customers a member can work on, empty for all of them
export class TeamMemberBrandsDto {
  @IsDefined()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => BrandAccessDto)
  brands: BrandAccessDto[];
}
