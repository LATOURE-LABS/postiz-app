import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class InboxListDto {
  @IsOptional()
  @IsString()
  integrationId?: string;

  @IsOptional()
  @IsString()
  customerId?: string;

  // open: all but done (unread and read)
  @IsOptional()
  @IsIn(['unread', 'read', 'done', 'open', 'all'])
  status?: 'unread' | 'read' | 'done' | 'open' | 'all' = 'all';

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  cursor?: string;
}

export class InboxScopeDto {
  @IsOptional()
  @IsString()
  integrationId?: string;

  @IsOptional()
  @IsString()
  customerId?: string;
}

export class InboxReplyDto {
  // a reply of spaces only is empty
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(8000)
  text: string;
}

export class InboxStatusDto {
  @IsIn(['unread', 'read', 'done'])
  status: 'unread' | 'read' | 'done';
}

export class InboxHideDto {
  @IsDefined()
  @IsBoolean()
  hidden: boolean;
}
