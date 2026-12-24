import { HttpException, Injectable } from '@nestjs/common';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';

export type Attempts = { key: string; limit: number; minutes: number };

// Counts tries (sign-in, codes, e-mails sent) and refuses the ones over the
// limit with a 429. Counted before the try, so that parallel requests cannot
// go past the limit.
@Injectable()
export class AttemptsService {
  async take(attempts: Attempts[]) {
    for (const { key, limit, minutes } of attempts) {
      const name = this.name(key);
      // the counter and its end are set together, it can never stay for good
      const result = await ioRedis
        .multi()
        .set(name, 0, 'EX', minutes * 60, 'NX')
        .incr(name)
        .exec();
      if (Number(result?.[1]?.[1]) > limit) {
        throw new HttpException('Too many attempts, try again later', 429);
      }
    }
  }

  async clear(attempts: Attempts[]) {
    for (const { key } of attempts) {
      await ioRedis.del(this.name(key));
    }
  }

  private name(key: string) {
    return `attempts:${key.toLowerCase()}`;
  }
}
