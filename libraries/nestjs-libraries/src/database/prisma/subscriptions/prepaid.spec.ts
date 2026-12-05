import dayjs from 'dayjs';
import {
  daysLeft,
  dueReminder,
  graceEndsAt,
  isPastGrace,
  nextPrepaidPeriod,
  planPrice,
} from './prepaid';
import { pricing } from './pricing';

const now = new Date('2026-12-05T10:00:00.000Z');

describe('prepaid periods', () => {
  it('prices a plan from pricing.ts', () => {
    expect(planPrice('STANDARD', 'MONTHLY')).toBe(pricing.STANDARD.month_price);
    expect(planPrice('STANDARD', 'YEARLY')).toBe(pricing.STANDARD.year_price);
  });

  it('starts now without a running period', () => {
    const { start, end } = nextPrepaidPeriod(null, 'STANDARD', 'MONTHLY', now);
    expect(start.toISOString()).toBe('2026-12-05T10:00:00.000Z');
    expect(end.toISOString()).toBe('2027-01-05T10:00:00.000Z');
  });

  it('renews the same plan from the end of the running period', () => {
    const cancelAt = new Date('2026-12-20T00:00:00.000Z');
    const { start, end } = nextPrepaidPeriod(
      { tier: 'STANDARD', period: 'MONTHLY', cancelAt },
      'STANDARD',
      'MONTHLY',
      now
    );
    expect(start.toISOString()).toBe('2026-12-20T00:00:00.000Z');
    expect(end.toISOString()).toBe('2027-01-20T00:00:00.000Z');
  });

  it('changes plan now and converts the time left at the new price', () => {
    // Solo monthly paid until 2027-01-05: a whole month (31 days) left
    const cancelAt = new Date('2027-01-05T10:00:00.000Z');
    const { start, end, creditMs } = nextPrepaidPeriod(
      { tier: 'STANDARD', period: 'MONTHLY', cancelAt },
      'PRO',
      'MONTHLY',
      now
    );
    expect(start.toISOString()).toBe(now.toISOString());
    // 4 900 F of Solo left, worth 4 900 / 14 900 of a 31-day Pro month
    const expected =
      (31 * 24 * 3600 * 1000 * pricing.STANDARD.month_price) /
      pricing.PRO.month_price;
    expect(Math.abs(creditMs - expected)).toBeLessThan(1000);
    expect(dayjs(end).diff(dayjs('2027-01-05T10:00:00.000Z'), 'ms')).toBeCloseTo(
      creditMs,
      -4
    );
  });

  it('gives more time when moving to a cheaper plan', () => {
    // Pro yearly with half a year left, moving to Solo monthly
    const { end, creditMs } = nextPrepaidPeriod(
      {
        tier: 'PRO',
        period: 'YEARLY',
        cancelAt: dayjs(now).add(6, 'month').toDate(),
      },
      'STANDARD',
      'MONTHLY',
      now
    );
    expect(creditMs).toBeGreaterThan(0);
    // about 74 500 F of Pro left buys about 15 months of Solo
    expect(dayjs(end).diff(dayjs(now), 'month')).toBeGreaterThanOrEqual(15);
  });

  it('converts the time left when moving the same plan to yearly', () => {
    const { start, creditMs } = nextPrepaidPeriod(
      {
        tier: 'STANDARD',
        period: 'MONTHLY',
        cancelAt: dayjs(now).add(10, 'day').toDate(),
      },
      'STANDARD',
      'YEARLY',
      now
    );
    expect(start.toISOString()).toBe(now.toISOString());
    expect(creditMs).toBeGreaterThan(0);
  });

  it('gives no credit for a plan given by hand (no end date)', () => {
    const { creditMs } = nextPrepaidPeriod(
      { tier: 'STANDARD', period: 'MONTHLY', cancelAt: null },
      'PRO',
      'MONTHLY',
      now
    );
    expect(creditMs).toBe(0);
  });

  it('starts another plan now', () => {
    const { start } = nextPrepaidPeriod(
      { tier: 'STANDARD', period: 'MONTHLY', cancelAt: new Date('2026-12-20T00:00:00.000Z') },
      'PRO',
      'YEARLY',
      now
    );
    expect(start.toISOString()).toBe(now.toISOString());
  });

  it('starts now when the period is over (grace)', () => {
    const { start } = nextPrepaidPeriod(
      { tier: 'STANDARD', period: 'MONTHLY', cancelAt: new Date('2026-12-03T00:00:00.000Z') },
      'STANDARD',
      'MONTHLY',
      now
    );
    expect(start.toISOString()).toBe(now.toISOString());
  });

  it('drops the milliseconds (cancelAt is stored from a unix time)', () => {
    const { end } = nextPrepaidPeriod(
      null,
      'STANDARD',
      'MONTHLY',
      new Date('2026-12-05T10:00:00.789Z')
    );
    expect(end.getMilliseconds()).toBe(0);
  });

  it('keeps the plan 3 days after the end', () => {
    const paidUntil = new Date('2026-12-05T00:00:00.000Z');
    expect(graceEndsAt(paidUntil).toISOString()).toBe('2026-12-08T00:00:00.000Z');
    expect(isPastGrace(paidUntil, new Date('2026-12-07T23:00:00.000Z'))).toBe(false);
    expect(isPastGrace(paidUntil, new Date('2026-12-08T01:00:00.000Z'))).toBe(true);
  });
});

describe('renewal reminders', () => {
  const paidUntil = dayjs(now).add(7, 'day').toDate();

  it('counts whole days left', () => {
    expect(daysLeft(paidUntil, now)).toBe(7);
    expect(daysLeft(dayjs(now).add(1, 'hour').toDate(), now)).toBe(1);
    expect(daysLeft(now, now)).toBe(0);
  });

  it('sends J-7, then J-3, then J0, once each', () => {
    const first = dueReminder(paidUntil, [], now);
    expect(first?.key).toBe('J-7');

    let sent = first!.markAsSent;
    expect(dueReminder(paidUntil, sent, dayjs(now).add(1, 'day').toDate())).toBeNull();

    const second = dueReminder(paidUntil, sent, dayjs(now).add(4, 'day').toDate());
    expect(second?.key).toBe('J-3');
    sent = [...sent, ...second!.markAsSent];

    const last = dueReminder(paidUntil, sent, paidUntil);
    expect(last?.key).toBe('J-0');
    sent = [...sent, ...last!.markAsSent];

    expect(dueReminder(paidUntil, sent, paidUntil)).toBeNull();
  });

  it('skips the earlier reminders when the period is paid late', () => {
    const due = dueReminder(paidUntil, [], dayjs(now).add(5, 'day').toDate());
    expect(due?.key).toBe('J-3');
    expect(due?.markAsSent).toEqual(['J-7', 'J-3']);
  });

  it('sends nothing more than 7 days before, or after the end', () => {
    expect(dueReminder(paidUntil, [], dayjs(now).subtract(1, 'day').toDate())).toBeNull();
    expect(dueReminder(paidUntil, [], dayjs(paidUntil).add(1, 'day').toDate())).toBeNull();
  });
});
