import { HttpException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { AdminClientsRepository } from '@gitroom/nestjs-libraries/database/prisma/admin-clients/admin-clients.repository';
import {
  isInTrial,
  TRIAL_TIER,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/trial';
import { permanentSubscription } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/permanent.access';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { AiUsageService } from '@gitroom/nestjs-libraries/database/prisma/ai-usage/ai-usage.service';

export const clientStatuses = [
  'subscribed',
  'trial',
  'cancelled',
  'trial_ended',
  'free',
] as const;
export type ClientStatus = (typeof clientStatuses)[number];

type ClientOrganization = {
  id: string;
  name: string;
  createdAt: Date;
  trialEndsAt: Date | null;
  subscription: {
    subscriptionTier: string;
    period: string;
    provider: string;
    createdAt: Date;
    cancelAt: Date | null;
    isLifetime: boolean;
    deletedAt: Date | null;
  } | null;
  _count: { users: number };
};

// The access given on the server (permanent.access.ts) is not in the database
const withPermanentAccess = <O extends { id: string; subscription: unknown }>(
  org: O
): O => ({
  ...org,
  subscription: permanentSubscription(org.id) || org.subscription,
});

// The organizations of the instance, for the super admin back office
@Injectable()
export class AdminClientsService {
  constructor(
    private _adminClientsRepository: AdminClientsRepository,
    private _subscriptionService: SubscriptionService,
    private _aiUsageService: AiUsageService
  ) {}

  private status(org: {
    trialEndsAt: Date | null;
    subscription: { deletedAt: Date | null } | null;
  }): ClientStatus {
    if (org.subscription && !org.subscription.deletedAt) {
      return 'subscribed';
    }
    if (isInTrial(org)) {
      return 'trial';
    }
    // the plan was removed (by hand or by the billing service) and none since
    if (org.subscription?.deletedAt) {
      return 'cancelled';
    }
    return org.trialEndsAt ? 'trial_ended' : 'free';
  }

  // one line of the clients list; `channels` are the active ones
  private row(
    org: ClientOrganization,
    email: string | null,
    channels: { customerId: string | null }[],
    aiCostUsd: number
  ) {
    const status = this.status(org);
    return {
      id: org.id,
      name: org.name,
      email,
      members: org._count.users,
      createdAt: org.createdAt,
      trialEndsAt: org.trialEndsAt,
      status,
      tier:
        status === 'subscribed'
          ? org.subscription!.subscriptionTier
          : status === 'trial'
          ? TRIAL_TIER
          : 'FREE',
      subscription:
        status === 'subscribed'
          ? {
              period: org.subscription!.period,
              provider: org.subscription!.provider,
              createdAt: org.subscription!.createdAt,
              cancelAt: org.subscription!.cancelAt,
              isLifetime: org.subscription!.isLifetime,
            }
          : null,
      // when the last plan was removed, for a cancelled client
      cancelledAt:
        status === 'cancelled' ? org.subscription!.deletedAt : null,
      channels: channels.length,
      brands: new Set(channels.filter((c) => c.customerId).map((c) => c.customerId))
        .size,
      // real AI spend of this month, in USD
      aiCostUsd,
    };
  }

  async list(
    search: string | undefined,
    page: number,
    limit: number,
    status?: ClientStatus
  ) {
    const take = Math.min(Math.max(limit, 1), 100);
    const [organizations, total] = await this._adminClientsRepository.list(
      search?.trim() || undefined,
      Math.max(page, 0) * take,
      take,
      status
    );

    const ids = organizations.map((o) => o.id);
    const [channels, aiCost] = await Promise.all([
      this._adminClientsRepository.activeChannels(ids),
      this._aiUsageService.monthlyCostOf(ids),
    ]);

    return {
      total,
      page,
      clients: organizations.map((org) =>
        this.row(
          withPermanentAccess(org),
          org.users[0]?.user?.email || null,
          channels.filter((c) => c.organizationId === org.id),
          aiCost.get(org.id) || 0
        )
      ),
    };
  }

  // A client in full: the line of the list, the plan, members, customers
  // (brands) with their channels and the AI credits of the period
  async get(organizationId: string) {
    const [found, customers, integrations] =
      await this._adminClientsRepository.getClient(organizationId);
    if (!found) {
      throw new HttpException('Organization not found', 404);
    }
    const org = withPermanentAccess(found);

    const [credits, usage] = await Promise.all([
      this._aiUsageService.credits(organizationId),
      this._aiUsageService.monthlyUsageOf(organizationId),
    ]);
    const active = integrations.filter((i) => !i.disabled);
    const subscription =
      org.subscription && !org.subscription.deletedAt ? org.subscription : null;

    return {
      ...this.row(
        org,
        org.users.find((u) => u.role === 'SUPERADMIN')?.user.email || null,
        active,
        usage.costUsd
      ),
      subscription: subscription
        ? {
            tier: subscription.subscriptionTier,
            period: subscription.period,
            provider: subscription.provider,
            createdAt: subscription.createdAt,
            cancelAt: subscription.cancelAt,
            isLifetime: subscription.isLifetime,
            totalChannels: subscription.totalChannels,
          }
        : null,
      membersList: org.users.map((u) => ({
        id: u.user.id,
        name: [u.user.name, u.user.lastName].filter(Boolean).join(' ') || null,
        email: u.user.email,
        role: u.role,
        disabled: u.disabled,
      })),
      brandsList: customers.map((c) => ({
        id: c.id,
        name: c.name,
        channels: integrations.filter((i) => i.customerId === c.id).length,
      })),
      channelsList: integrations.map((i) => ({
        id: i.id,
        name: i.customName || i.name,
        provider: i.providerIdentifier,
        brandId: i.customerId,
        disabled: i.disabled,
        refreshNeeded: i.refreshNeeded,
        inBetweenSteps: i.inBetweenSteps,
      })),
      ai: {
        used: credits.used,
        quota: credits.quota,
        periodStart: credits.periodStart,
        requests: usage.requests,
        costUsd: usage.costUsd,
      },
    };
  }

  // Adds `days` to the trial, counted from today when it is already over
  async extendTrial(organizationId: string, days: number) {
    const org = await this._adminClientsRepository.getTrialEnd(organizationId);
    if (!org) {
      throw new HttpException('Organization not found', 404);
    }
    const from =
      org.trialEndsAt && dayjs(org.trialEndsAt).isAfter(dayjs())
        ? dayjs(org.trialEndsAt)
        : dayjs();
    return this._adminClientsRepository.setTrialEnd(
      organizationId,
      from.add(days, 'day').toDate()
    );
  }

  // A plan given by hand (paid outside of the app), the same way the
  // impersonation bar adds one. Only for an organization without a
  // subscription: one managed by a payment provider is never overwritten
  async setPlan(
    organizationId: string,
    adminUserId: string,
    tier: string,
    provider: string,
    months: number
  ) {
    if (await this._subscriptionService.getSubscription(organizationId)) {
      throw new HttpException(
        'This organization already has a plan, remove it first',
        400
      );
    }
    await this._subscriptionService.addSubscription(
      organizationId,
      adminUserId,
      tier,
      provider,
      dayjs().add(months, 'month').toDate()
    );
    return { success: true };
  }

  async removePlan(organizationId: string) {
    const subscription = await this._subscriptionService.getSubscription(
      organizationId
    );
    if (!subscription) {
      return { success: true };
    }
    if (subscription.isLifetime) {
      throw new HttpException('A lifetime plan cannot be removed here', 400);
    }
    await this._subscriptionService.deleteSubscriptionByOrgId(
      organizationId,
      subscription.provider
    );
    return { success: true };
  }

  async stats() {
    const now = new Date();
    const weeks = 8;
    const since = dayjs().startOf('week').subtract(weeks - 1, 'week');

    const [total, inTrial, trialEnded, perTier, signups] = await Promise.all([
      this._adminClientsRepository.countOrganizations({}),
      this._adminClientsRepository.countOrganizations({
        OR: [
          { subscription: { is: null } },
          { subscription: { is: { deletedAt: { not: null } } } },
        ],
        trialEndsAt: { gt: now },
      }),
      this._adminClientsRepository.countOrganizations({
        subscription: { is: null },
        trialEndsAt: { lte: now },
      }),
      this._adminClientsRepository.subscriptionsPerTier(),
      this._adminClientsRepository.signupsSince(since.toDate()),
    ]);

    return {
      total,
      inTrial,
      trialEnded,
      subscribed: perTier.reduce((sum, t) => sum + t._count._all, 0),
      perTier: perTier.map((t) => ({
        tier: t.subscriptionTier,
        count: t._count._all,
      })),
      signupsPerWeek: [...Array(weeks)].map((_, i) => {
        const start = since.add(i, 'week');
        return {
          week: start.format('YYYY-MM-DD'),
          count: signups.filter(
            (s) =>
              !dayjs(s.createdAt).isBefore(start) &&
              dayjs(s.createdAt).isBefore(start.add(1, 'week'))
          ).length,
        };
      }),
    };
  }
}
