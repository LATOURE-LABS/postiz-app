import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withActiveSubscription } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/active.subscription';
import { permanentSubscription } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/permanent.access';
import { SubscriptionRepository } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.repository';

const repository = (row: unknown = null) =>
  new SubscriptionRepository(
    { model: { subscription: { findFirst: vi.fn(async () => row) } } } as any,
    ...(Array(7).fill({}) as [any, any, any, any, any, any, any])
  );

describe('permanent access', () => {
  beforeEach(() => vi.stubEnv('PERMANENT_ACCESS_ORGS', ' org-1 , org-2,'));
  afterEach(() => vi.unstubAllEnvs());

  it('is a lifetime plan of the highest level, without an end', () => {
    expect(permanentSubscription('org-1')).toMatchObject({
      subscriptionTier: 'ULTIMATE',
      isLifetime: true,
      endsAt: null,
      cancelAt: null,
    });
    expect(permanentSubscription('org-2')).not.toBeNull();
  });

  it('is only for the exact ids of the list', () => {
    for (const id of ['', 'org', 'org-11', 'ORG-1', ',']) {
      expect(permanentSubscription(id)).toBeNull();
    }
    vi.stubEnv('PERMANENT_ACCESS_ORGS', '');
    expect(permanentSubscription('')).toBeNull();
    expect(permanentSubscription('org-1')).toBeNull();
  });

  it('wins over a removed or lower plan, everywhere a plan is read', async () => {
    const removed = { subscriptionTier: 'STANDARD', deletedAt: new Date() };
    expect(
      withActiveSubscription({ id: 'org-1', subscription: removed }).subscription
    ).toMatchObject({ subscriptionTier: 'ULTIMATE' });
    expect(
      withActiveSubscription({ id: 'other', subscription: removed }).subscription
    ).toBeNull();

    const repo = repository(null);
    for (const read of [
      repo.getSubscription('org-1'),
      repo.getSubscriptionByOrgId('org-1'),
      repo.getSubscriptionByOrganizationId('org-1'),
    ]) {
      expect(await read).toMatchObject({ isLifetime: true });
    }
    expect(await repo.getSubscription('other')).toBeNull();
  });
});
