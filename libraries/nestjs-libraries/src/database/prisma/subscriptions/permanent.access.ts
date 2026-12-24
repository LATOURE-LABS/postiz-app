import { SubscriptionTier } from '@prisma/client';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { TRIAL_TIER } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/trial';

// PERMANENT_ACCESS_ORGS: ids of organizations, separated by commas, that have
// the highest plan for good. It is only read from the environment of the
// server: no route, screen or database row can give this access or take it
// away. It reads as a lifetime plan, which billing never touches.
export const permanentOrganizations = () =>
  (process.env.PERMANENT_ACCESS_ORGS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

export const permanentSubscription = (organizationId: string) =>
  permanentOrganizations().includes(organizationId)
    ? {
        id: `permanent-${organizationId}`,
        organizationId,
        subscriptionTier: TRIAL_TIER as SubscriptionTier,
        provider: process.env.STRIPE_PUBLISHABLE_KEY ? 'stripe' : 'external',
        identifier: null as string | null,
        cancelAt: null as Date | null,
        endsAt: null as Date | null,
        period: 'YEARLY' as const,
        totalChannels: pricing[TRIAL_TIER].channel!,
        isLifetime: true,
        createdAt: new Date('2020-01-01T00:00:00Z'),
        updatedAt: new Date('2020-01-01T00:00:00Z'),
        deletedAt: null as Date | null,
      }
    : null;
