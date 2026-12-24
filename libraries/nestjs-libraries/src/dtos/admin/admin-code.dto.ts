import { Matches } from 'class-validator';

export class AdminCodeDto {
  @Matches(/^\d{6}$/)
  code: string;
}
