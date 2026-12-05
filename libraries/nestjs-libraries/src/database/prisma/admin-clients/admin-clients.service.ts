import { HttpException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { AdminClientsRepository } from '@gitroom/nestjs-libraries/database/prisma/admin-clients/admin-clients.repository';
import {
  isInTrial,
  TRIAL_TIER,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/trial';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { AiUsageService } from '@gitroom/nestjs-libraries/database/prisma/ai-usage/ai-usage.service';

export type ClientStatus = 'subscribed' | 'trial' | 'trial_ended' | 'free';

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
    return org.trialEndsAt ? 'trial_ended' : 'free';
  }

  async list(search: string | undefined, page: number, limit: number) {
    const take = Math.min(Math.max(limit, 1), 100);
    const [organizations, total] = await this._adminClientsRepository.list(
      search?.trim() || undefined,
      Math.max(page, 0) * take,
      take
    );

    const ids = organizations.map((o) => o.id);
    const [channels, aiCost] = await Promise.all([
      this._adminClientsRepository.activeChannels(ids),
      this._aiUsageService.monthlyCostOf(ids),
    ]);

    return {
      total,
      page,
      clients: organizations.map((org) => {
        const own = channels.filter((c) => c.organizationId === org.id);
        const status = this.status(org);
        return {
          id: org.id,
          name: org.name,
          email: org.users[0]?.user?.email || null,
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
                }
              : null,
          channels: own.length,
          brands: new Set(own.filter((c) => c.customerId).map((c) => c.customerId))
            .size,
          // real AI spend of this month, in USD
          aiCostUsd: aiCost.get(org.id) || 0,
        };
      }),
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
    provider: string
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
      provider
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
        subscription: { is: null },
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
