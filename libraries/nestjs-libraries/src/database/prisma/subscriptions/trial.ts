import dayjs from 'dayjs';

// TRIAL_DAYS turns on paid-only mode without Stripe: every new organization
// gets that many days of TRIAL_TIER, no payment method asked, and once they
// are over it is on the FREE plan (nothing can be created, nothing is
// published) until a subscription is added. Unset, nothing changes.
export const TRIAL_TIER = 'ULTIMATE';

export const trialDays = () => {
  const days = parseInt(process.env.TRIAL_DAYS || '', 10);
  return Number.isNaN(days) ? undefined : Math.max(days, 0);
};

export const isTrialEnabled = () => trialDays() !== undefined;

// Plans are enforced: by Stripe as upstream, or by the trial above
export const arePlansEnforced = () =>
  !!process.env.STRIPE_PUBLISHABLE_KEY || isTrialEnabled();

export const newTrialEndsAt = () => {
  const days = trialDays();
  return days === undefined ? null : dayjs().add(days, 'day').toDate();
};

export const isInTrial = (org?: { trialEndsAt?: Date | null } | null) =>
  !!org?.trialEndsAt && dayjs(org.trialEndsAt).isAfter(dayjs());

// Where the usage of the current trial counts from: TRIAL_DAYS before its end
// (a trial given again later starts over), never before the organization existed
export const trialStartedAt = (org: {
  createdAt?: Date | null;
  trialEndsAt?: Date | null;
}) => {
  const start = dayjs(org.trialEndsAt).subtract(trialDays() ?? 14, 'day');
  return org.createdAt && dayjs(org.createdAt).isAfter(start)
    ? dayjs(org.createdAt).toDate()
    : start.toDate();
};

// The plan of an organization: its subscription, else its trial, else FREE.
// `unenforced` is the plan every organization gets when no plan is enforced.
export const currentTier = (
  subscriptionTier: string | undefined | null,
  inTrial: boolean,
  unenforced: string
) =>
  subscriptionTier ||
  (!arePlansEnforced() ? unenforced : inTrial ? TRIAL_TIER : 'FREE');
