// A removed plan keeps its subscription row, with `deletedAt` as the date it
// ended. Prisma cannot filter a to-one relation in an include, so queries
// that load an organization with its subscription select `deletedAt` and
// pass the result through these: a removed plan reads as no subscription.
// An organization with permanent access always has one (permanent.access.ts).

import { permanentSubscription } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/permanent.access';

type Removable = { deletedAt: Date | null };

export const activeSubscription = <T extends Removable>(
  subscription: T | null | undefined
): Omit<T, 'deletedAt'> | null => {
  if (!subscription || subscription.deletedAt) {
    return null;
  }
  const { deletedAt: _deletedAt, ...active } = subscription;
  return active;
};

export const withActiveSubscription = <
  O extends { id: string; subscription: Removable | null }
>(
  org: O
): Omit<O, 'subscription'> & {
  subscription: Omit<NonNullable<O['subscription']>, 'deletedAt'> | null;
} => ({
  ...org,
  subscription: activeSubscription(
    permanentSubscription(org.id) || org.subscription
  ) as unknown as Omit<
    NonNullable<O['subscription']>,
    'deletedAt'
  > | null,
});
