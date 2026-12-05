import dayjs from 'dayjs';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';

// Prepaid periods, for payment providers without subscriptions (FeexPay):
// every payment buys one month or one year, stored as the subscription's
// cancelAt. Past that date the organization keeps its plan for GRACE_DAYS,
// then the subscription is removed and it is back on FREE, like at the end
// of the trial. Renewal reminders go out REMINDER_DAYS before the end.

export const GRACE_DAYS = 3;
export const REMINDER_DAYS = [7, 3, 0] as const;

export type PaidTier = 'STANDARD' | 'PRO' | 'TEAM' | 'ULTIMATE';
export type PaidPeriod = 'MONTHLY' | 'YEARLY';

export const planPrice = (tier: PaidTier, period: PaidPeriod) => {
  const plan = pricing[tier];
  if (!plan) {
    throw new Error(`Unknown plan ${tier}`);
  }
  return period === 'YEARLY' ? plan.year_price : plan.month_price;
};

// The period a new payment pays for. Renewing the plan already paid for
// starts when the current period ends (paying early loses nothing). Any
// other plan, or no running period, starts now.
export const nextPrepaidPeriod = (
  current: { tier: string; cancelAt: Date | null } | null,
  tier: PaidTier,
  period: PaidPeriod,
  now = new Date()
) => {
  // whole seconds: the end is also stored as the subscription's cancelAt,
  // which is written from a unix timestamp
  const start = (
    current?.cancelAt &&
    current.tier === tier &&
    dayjs(current.cancelAt).isAfter(now)
      ? dayjs(current.cancelAt)
      : dayjs(now)
  ).millisecond(0);
  const end = start.add(1, period === 'YEARLY' ? 'year' : 'month');
  return { start: start.toDate(), end: end.toDate() };
};

// The end of the grace period: the subscription is removed after it
export const graceEndsAt = (paidUntil: Date) =>
  dayjs(paidUntil).add(GRACE_DAYS, 'day').toDate();

export const isPastGrace = (paidUntil: Date, now = new Date()) =>
  dayjs(now).isAfter(graceEndsAt(paidUntil));

// Whole days left until paidUntil, rounded up (0 on the last day)
export const daysLeft = (paidUntil: Date, now = new Date()) =>
  Math.ceil(dayjs(paidUntil).diff(dayjs(now), 'hour', true) / 24);

export const reminderKey = (days: number) => `J-${days}`;

// The reminder to send now, if any: the most urgent one not sent yet. The
// earlier ones are skipped (a payment made late must not get "7 days left"
// after "3 days left"), so the caller stores them all as sent.
export const dueReminder = (
  paidUntil: Date,
  sent: string[],
  now = new Date()
) => {
  const left = daysLeft(paidUntil, now);
  if (left < 0) {
    return null;
  }
  const due = [...REMINDER_DAYS]
    .sort((a, b) => a - b)
    .find((d) => left <= d && !sent.includes(reminderKey(d)));
  if (due === undefined) {
    return null;
  }
  return {
    key: reminderKey(due),
    daysLeft: left,
    markAsSent: REMINDER_DAYS.filter((d) => d >= due).map(reminderKey),
  };
};
