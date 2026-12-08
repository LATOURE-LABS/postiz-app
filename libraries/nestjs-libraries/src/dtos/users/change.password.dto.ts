import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  current: string;

  // the same rule as at sign-up
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  password: string;
}
