import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AttemptsService } from '@gitroom/nestjs-libraries/services/attempts.service';

const counters = vi.hoisted(() => new Map<string, number>());
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({
  ioRedis: {
    multi: () => {
      const results: [null, unknown][] = [];
      const chain = {
        set: (key: string) => {
          if (!counters.has(key)) {
            counters.set(key, 0);
          }
          results.push([null, 'OK']);
          return chain;
        },
        incr: (key: string) => {
          counters.set(key, counters.get(key)! + 1);
          results.push([null, counters.get(key)]);
          return chain;
        },
        exec: async () => results,
      };
      return chain;
    },
    del: async (key: string) => counters.delete(key),
  },
}));

describe('AttemptsService', () => {
  const service = new AttemptsService();
  const attempts = [{ key: 'login:Me@Example.com', limit: 3, minutes: 15 }];
  beforeEach(() => counters.clear());

  it('refuses with a 429 over the limit, whatever the case of the address', async () => {
    for (let i = 0; i < 3; i++) {
      await service.take(attempts);
    }
    await expect(
      service.take([{ ...attempts[0], key: 'login:me@example.com' }])
    ).rejects.toMatchObject({ status: 429 });
  });

  it('starts over after a success', async () => {
    for (let i = 0; i < 3; i++) {
      await service.take(attempts);
    }
    await service.clear(attempts);
    await expect(service.take(attempts)).resolves.toBeUndefined();
  });
});
