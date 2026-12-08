import { describe, expect, it, vi } from 'vitest';
import { DailyStatsService } from '@gitroom/nestjs-libraries/database/prisma/daily-stats/daily-stats.service';
import { DailyStatsRepository } from '@gitroom/nestjs-libraries/database/prisma/daily-stats/daily-stats.repository';
import { CustomerAccessService } from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.service';
import { CustomerAccessRepository } from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.repository';

// channel 'a1' belongs to customer 'a', 'b1' to 'b'; 'limited' only sees 'a'
const channels = [
  { id: 'a1', customerId: 'a' },
  { id: 'b1', customerId: 'b' },
];
const member = { org: { id: 'org', users: [{ role: 'USER' }] } };
const admin = {
  org: { id: 'org', users: [{ role: 'ADMIN' }] },
  user: { id: 'admin' },
};
const limited = { ...member, user: { id: 'limited' } };

const rows = [
  { date: '2026-11-01', key: 'followers', value: 120 },
  { date: '2026-11-01', key: 'reach', value: 40 },
  { date: '2026-11-03', key: 'followers', value: 122 },
];

const setup = () => {
  const repository = {
    getChannel: vi.fn(async (_org: string, id: string) =>
      channels.some((channel) => channel.id === id) ? { id } : null
    ),
    getDays: vi.fn(async () => rows),
    bounds: vi.fn(async () => ({
      firstDate: '2026-10-02',
      lastDate: '2026-12-07',
    })),
  };
  const access = new CustomerAccessService({
    getAccess: vi.fn(async (_org: string, user: string) =>
      user === 'limited' ? [{ customerId: 'a', level: 'draft' }] : []
    ),
    channelsCustomers: vi.fn(async (_org: string, ids: string[]) =>
      channels.filter((channel) => ids.includes(channel.id))
    ),
  } as unknown as CustomerAccessRepository);

  return {
    repository,
    service: new DailyStatsService(
      repository as unknown as DailyStatsRepository,
      {} as any,
      {} as any,
      {} as any,
      access
    ),
  };
};

describe('DailyStatsService', () => {
  describe('missingDays', () => {
    it('is every day of the window up to yesterday on a first run', () => {
      const { service } = setup();
      expect(service.missingDays('2026-12-08', 3, [])).toEqual([
        '2026-12-05',
        '2026-12-06',
        '2026-12-07',
      ]);
      expect(service.missingDays('2026-12-08', 30, [])).toHaveLength(30);
    });

    it('leaves out the days already saved and never today', () => {
      const { service } = setup();
      expect(
        service.missingDays('2026-12-08', 4, [
          '2026-12-04',
          '2026-12-06',
          '2026-12-08',
        ])
      ).toEqual(['2026-12-05', '2026-12-07']);
    });

    it('is empty when the window is saved', () => {
      const { service } = setup();
      expect(
        service.missingDays('2026-03-01', 2, ['2026-02-27', '2026-02-28'])
      ).toEqual([]);
    });
  });

  describe('rangeToLoad', () => {
    it('is the shortest range reaching the oldest missing day', () => {
      const { service } = setup();
      expect(service.rangeToLoad([7, 30, 90], '2026-12-08', ['2026-12-07'])).toBe(
        7
      );
      expect(
        service.rangeToLoad([90, 7, 30], '2026-12-08', ['2026-11-20', '2026-12-07'])
      ).toBe(30);
      expect(service.rangeToLoad([7, 30], '2026-12-08', ['2026-09-01'])).toBe(
        30
      );
    });
  });

  describe('dailyValues', () => {
    it('keeps the keyed daily metrics on the missing days only', () => {
      const { service } = setup();
      expect(
        service.dailyValues(
          [
            {
              label: 'Followers',
              key: 'followers',
              percentageChange: 0,
              data: [
                { date: '2026-12-06', total: '100' },
                { date: '2026-12-07', total: '101' },
                { date: '2026-12-08', total: '102' },
              ],
            },
            {
              label: 'No key',
              percentageChange: 0,
              data: [{ date: '2026-12-07', total: '5' }],
            },
            {
              label: 'Reach',
              key: 'reach',
              percentageChange: 0,
              notDaily: true,
              data: [{ date: '2026-12-07', total: '9' }],
            },
            {
              label: 'Likes',
              key: 'likes',
              percentageChange: 0,
              data: [
                { date: '2026-12-07', total: 'n/a' },
                { date: '2026-12-07T00:00:00Z', total: '3' },
              ],
            },
            {
              label: 'Likes again',
              key: 'likes',
              percentageChange: 0,
              data: [{ date: '2026-12-07', total: '8' }],
            },
          ],
          ['2026-12-07']
        )
      ).toEqual([
        { date: '2026-12-07', key: 'followers', value: 101 },
        { date: '2026-12-07', key: 'likes', value: 3 },
      ]);
    });
  });

  describe('daily', () => {
    it('groups the saved values by day, with the first and last days', async () => {
      const { service, repository } = setup();
      expect(
        await service.daily(admin, 'a1', '2026-11-01', '2026-11-30')
      ).toEqual({
        days: [
          { date: '2026-11-01', values: { followers: 120, reach: 40 } },
          { date: '2026-11-03', values: { followers: 122 } },
        ],
        firstDate: '2026-10-02',
        lastDate: '2026-12-07',
      });
      expect(repository.getDays).toHaveBeenCalledWith(
        'a1',
        '2026-11-01',
        '2026-11-30'
      );
    });

    it('is empty with null bounds when nothing is saved', async () => {
      const { service, repository } = setup();
      repository.getDays.mockResolvedValueOnce([]);
      repository.bounds.mockResolvedValueOnce({
        firstDate: null,
        lastDate: null,
      });
      expect(
        await service.daily(admin, 'a1', '2026-11-01', '2026-11-30')
      ).toEqual({ days: [], firstDate: null, lastDate: null });
    });

    it('refuses wrong days and more than 400 days', async () => {
      const { service } = setup();
      for (const [from, to] of [
        ['2026-11-30', '2026-11-01'],
        ['2026-02-30', '2026-03-10'],
        ['2026-1-1', '2026-02-01'],
        ['2025-01-01', '2026-02-05'],
      ]) {
        await expect(service.daily(admin, 'a1', from, to)).rejects.toMatchObject(
          { status: 400 }
        );
      }
      await expect(
        service.daily(admin, 'a1', '2025-01-01', '2026-02-04')
      ).resolves.toBeTruthy();
    });

    it('is 404 for a channel of another organization', async () => {
      const { service } = setup();
      await expect(
        service.daily(admin, 'other', '2026-11-01', '2026-11-30')
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('access', () => {
    it('lets a member read the channels of the customers they see', async () => {
      const { service } = setup();
      await expect(
        service.daily(limited, 'a1', '2026-11-01', '2026-11-30')
      ).resolves.toBeTruthy();
    });

    it('is 403 brand_access for another customer, without reading the stats', async () => {
      const { service, repository } = setup();
      await expect(
        service.daily(limited, 'b1', '2026-11-01', '2026-11-30')
      ).rejects.toMatchObject({
        status: 403,
        response: { section: 'brand_access' },
      });
      expect(repository.getDays).not.toHaveBeenCalled();
    });
  });
});
