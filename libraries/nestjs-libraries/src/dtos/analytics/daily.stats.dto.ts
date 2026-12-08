import { Matches } from 'class-validator';

// The days of GET /analytics/:integration/daily, both included
export class DailyStatsDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to: string;
}
