import { Injectable } from '@nestjs/common';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { SubscriptionRepository } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.repository';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { Organization } from '@prisma/client';
import dayjs from 'dayjs';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import {
  isInTrial,
  TRIAL_TIER,
  trialStartedAt,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/trial';
import {
  AuthorizationActions,
  Sections,
  SubscriptionException,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';

@Injectable()
export class SubscriptionService {
  constructor(
    private readonly _subscriptionRepository: SubscriptionRepository,
    private readonly _integrationService: IntegrationService,
    private readonly _organizationService: OrganizationService
  ) {}

  getSubscriptionByOrganizationId(organizationId: string) {
    return this._subscriptionRepository.getSubscriptionByOrganizationId(
      organizationId
    );
  }

  async isInTrial(organizationId: string) {
    return isInTrial(await this._organizationService.getOrgById(organizationId));
  }

  // An organization still on its trial, with no plan yet. isTrailing is
  // Stripe's trial: without Stripe it is never cleared, so the TRIAL_DAYS
  // trial is read instead
  async isTrialing(organization: Organization) {
    if (process.env.STRIPE_PUBLISHABLE_KEY) {
      return organization.isTrailing;
    }

    return (
      isInTrial(organization) &&
      !(await this._subscriptionRepository.getSubscription(organization.id))
    );
  }

  // What lets an organization publish: a subscription, or a trial not over yet
  async hasActiveAccess(organizationId: string) {
    return (
      !!(await this._subscriptionRepository.getSubscription(organizationId)) ||
      (await this.isInTrial(organizationId))
    );
  }

  async useCredit<T>(
    organization: Organization,
    type = 'ai_images',
    func: (creditId: string) => Promise<T>,
    enforce = true
  ): Promise<T> {
    const limit = enforce
      ? await this.creditsLimit(organization, type)
      : undefined;

    const credit =
      enforce && !limit
        ? null
        : await this._subscriptionRepository.reserveCredit(
            organization.id,
            type,
            limit || undefined
          );

    if (!credit) {
      throw new SubscriptionException({
        action: AuthorizationActions.Create,
        section:
          type === 'ai_videos' ? Sections.VIDEOS_PER_MONTH : Sections.AI,
      });
    }

    try {
      return await func(credit.id);
    } catch (err) {
      await this._subscriptionRepository.refundCredits(
        organization.id,
        credit.id
      );
      throw err;
    }
  }

  getCode(code: string) {
    return this._subscriptionRepository.getCode(code);
  }

  // Customer-keyed flows must never touch a subscription owned by another provider
  private async isManagedBy(customerId: string, provider: string) {
    const current =
      await this._subscriptionRepository.getSubscriptionByCustomerId(
        customerId
      );
    return !current || current.provider === provider;
  }

  async deleteSubscription(customerId: string, provider: string) {
    if (!(await this.isManagedBy(customerId, provider))) {
      return { count: 0 };
    }
    await this.modifySubscription(
      customerId,
      pricing.FREE.channel || 0,
      'FREE'
    );
    return this._subscriptionRepository.deleteSubscriptionByCustomerId(
      customerId,
      provider
    );
  }

  // Store-managed subscriptions (RevenueCat etc.) have no Stripe customer, they are keyed by org
  async deleteSubscriptionByOrgId(organizationId: string, provider: string) {
    const current = await this._subscriptionRepository.getSubscriptionByOrgId(
      organizationId
    );
    if (!current || current.provider !== provider || current.isLifetime) {
      return false;
    }

    await this.modifySubscriptionByOrg(
      organizationId,
      pricing.FREE.channel || 0,
      'FREE'
    );
    return this._subscriptionRepository.deleteSubscriptionByOrgId(
      organizationId,
      provider
    );
  }

  // Removes the plans given by hand that are over (expirePlansWorkflow)
  async expirePlans() {
    let expired = 0;
    for (const plan of await this._subscriptionRepository.getEndedPlans()) {
      try {
        if (
          await this.deleteSubscriptionByOrgId(
            plan.organizationId,
            plan.provider
          )
        ) {
          expired++;
        }
      } catch (err) {
        // one plan must not keep the next ones open
        console.error(
          `Could not end the plan of organization ${plan.organizationId}:`,
          err
        );
      }
    }
    return { expired };
  }

  // A plan set by another provider takes over the organization's row: a
  // plan given by hand (a row left by a removed plan is reused when the new
  // plan is saved). A lifetime plan is never taken over (false).
  async takeOverSubscription(organizationId: string, provider: string) {
    const current = await this._subscriptionRepository.getSubscriptionByOrgId(
      organizationId
    );
    if (current?.isLifetime) {
      return false;
    }
    if (current && current.provider !== provider) {
      await this._subscriptionRepository.setProvider(organizationId, provider);
    }
    return true;
  }

  updateCustomerId(organizationId: string, customerId: string) {
    return this._subscriptionRepository.updateCustomerId(
      organizationId,
      customerId
    );
  }

  updateCancelAt(organizationId: string, cancelAt: number | null) {
    return this._subscriptionRepository.updateCancelAt(
      organizationId,
      cancelAt
    );
  }

  async checkSubscription(organizationId: string, subscriptionId: string) {
    return await this._subscriptionRepository.checkSubscription(
      organizationId,
      subscriptionId
    );
  }

  async modifySubscriptionByOrg(
    organizationId: string,
    totalChannels: number,
    billing: 'FREE' | 'STANDARD' | 'TEAM' | 'PRO' | 'ULTIMATE'
  ) {
    if (!organizationId) {
      return false;
    }

    const getCurrentSubscription =
      (await this._subscriptionRepository.getSubscriptionByOrgId(
        organizationId
      ))!;

    const from = pricing[getCurrentSubscription?.subscriptionTier || 'FREE'];
    const to = pricing[billing];

    const allChannels = await this._integrationService.getIntegrationsList(
      organizationId
    );
    const currentTotalChannels = allChannels.filter((f) => !f.disabled);

    if (currentTotalChannels.length > totalChannels) {
      await this._integrationService.disableIntegrations(
        organizationId,
        currentTotalChannels.length - totalChannels
      );
    }

    // channels are auto-disabled when a subscription lapses; once the new plan
    // can hold all of them and the limit grew, enable everything back (partial
    // enabling or same-plan updates would risk enabling channels the user
    // disabled on purpose)
    if (
      billing !== 'FREE' &&
      currentTotalChannels.length < allChannels.length &&
      allChannels.length <= totalChannels &&
      totalChannels > (getCurrentSubscription?.totalChannels || 0)
    ) {
      try {
        await this._integrationService.enableAllIntegrations(organizationId);
      } catch (err) {
        console.error(
          'Error enabling channels after subscription change:',
          err
        );
      }
    }

    if (from.team_members && !to.team_members) {
      await this._organizationService.disableOrEnableNonSuperAdminUsers(
        organizationId,
        true
      );
    }

    if (!from.team_members && to.team_members) {
      await this._organizationService.disableOrEnableNonSuperAdminUsers(
        organizationId,
        false
      );
    }

    if (billing === 'FREE') {
      await this._integrationService.changeActiveCron(organizationId);
    }

    return true;
  }

  async modifySubscription(
    customerId: string,
    totalChannels: number,
    billing: 'FREE' | 'STANDARD' | 'TEAM' | 'PRO' | 'ULTIMATE'
  ) {
    if (!customerId) {
      return false;
    }

    const getOrgByCustomerId =
      await this._subscriptionRepository.getOrganizationByCustomerId(
        customerId
      );

    const getCurrentSubscription =
      (await this._subscriptionRepository.getSubscriptionByCustomerId(
        customerId
      ))!;

    if (
      !getOrgByCustomerId ||
      (getCurrentSubscription && getCurrentSubscription?.isLifetime)
    ) {
      return false;
    }

    const from = pricing[getCurrentSubscription?.subscriptionTier || 'FREE'];
    const to = pricing[billing];

    const allChannels = await this._integrationService.getIntegrationsList(
      getOrgByCustomerId?.id!
    );
    const currentTotalChannels = allChannels.filter((f) => !f.disabled);

    if (currentTotalChannels.length > totalChannels) {
      await this._integrationService.disableIntegrations(
        getOrgByCustomerId?.id!,
        currentTotalChannels.length - totalChannels
      );
    }

    // channels are auto-disabled when a subscription lapses; once the new plan
    // can hold all of them and the limit grew, enable everything back (partial
    // enabling or same-plan updates would risk enabling channels the user
    // disabled on purpose)
    if (
      billing !== 'FREE' &&
      currentTotalChannels.length < allChannels.length &&
      allChannels.length <= totalChannels &&
      totalChannels > (getCurrentSubscription?.totalChannels || 0)
    ) {
      try {
        await this._integrationService.enableAllIntegrations(
          getOrgByCustomerId?.id!
        );
      } catch (err) {
        console.error(
          'Error enabling channels after subscription change:',
          err
        );
      }
    }

    if (from.team_members && !to.team_members) {
      await this._organizationService.disableOrEnableNonSuperAdminUsers(
        getOrgByCustomerId?.id!,
        true
      );
    }

    if (!from.team_members && to.team_members) {
      await this._organizationService.disableOrEnableNonSuperAdminUsers(
        getOrgByCustomerId?.id!,
        false
      );
    }

    if (billing === 'FREE') {
      await this._integrationService.changeActiveCron(getOrgByCustomerId?.id!);
    }

    return true;
  }

  async createOrUpdateSubscription(
    provider: string,
    isTrailing: boolean,
    identifier: string,
    customerId: string,
    totalChannels: number,
    billing: 'STANDARD' | 'TEAM' | 'PRO' | 'ULTIMATE',
    period: 'MONTHLY' | 'YEARLY',
    cancelAt: number | null,
    code?: string,
    org?: string,
    endsAt: Date | null = null
  ) {
    if (!code) {
      if (!(await this.isManagedBy(customerId, provider))) {
        return {};
      }
      try {
        const load = await this.modifySubscription(
          customerId,
          totalChannels,
          billing
        );
        if (!load) {
          return {};
        }
      } catch (e) {
        console.error('Error modifying subscription:', e);
        return {};
      }
    }
    const saved = await this._subscriptionRepository.createOrUpdateSubscription(
      provider,
      isTrailing,
      identifier,
      customerId,
      totalChannels,
      billing,
      period,
      cancelAt,
      code,
      org ? { id: org } : undefined,
      endsAt
    );
    await this.disableOverNetworkLimit(billing, org, customerId);
    return saved;
  }

  // A plan of N brands takes N accounts of each network (pricing.ts): after a
  // plan change, the channels over that are disabled, the most recently
  // connected first. Never throws, it runs inside payment webhooks.
  private async disableOverNetworkLimit(
    billing: string,
    organizationId?: string,
    customerId?: string
  ) {
    try {
      const brands = pricing[billing]?.brands;
      const orgId =
        organizationId ||
        (customerId
          ? (
              await this._subscriptionRepository.getOrganizationByCustomerId(
                customerId
              )
            )?.id
          : undefined);
      if (!orgId || brands === undefined) {
        return;
      }

      const active = (await this._integrationService.getIntegrationsList(orgId))
        .filter((f) => !f.disabled && !f.refreshNeeded)
        .sort((a, b) => dayjs(a.createdAt).diff(dayjs(b.createdAt)));
      const perNetwork = new Map<string, number>();
      for (const channel of active) {
        const count = (perNetwork.get(channel.providerIdentifier) || 0) + 1;
        perNetwork.set(channel.providerIdentifier, count);
        if (count > brands) {
          await this._integrationService.disableChannel(orgId, channel.id);
        }
      }
    } catch (err) {
      console.error('Error applying the network limit of the plan:', err);
    }
  }

  async createOrUpdateSubscriptionByOrg(
    isTrailing: boolean,
    organizationId: string,
    provider: string,
    identifier: string,
    totalChannels: number,
    billing: 'STANDARD' | 'TEAM' | 'PRO' | 'ULTIMATE',
    period: 'MONTHLY' | 'YEARLY',
    cancelAt: number | null
  ) {
    const current = await this._subscriptionRepository.getSubscriptionByOrgId(
      organizationId
    );
    if (current && (current.isLifetime || current.provider !== provider)) {
      return {};
    }

    try {
      const load = await this.modifySubscriptionByOrg(
        organizationId,
        totalChannels,
        billing
      );
      if (!load) {
        return {};
      }
    } catch (e) {
      console.error('Error modifying subscription:', e);
      return {};
    }

    const saved = await this._subscriptionRepository.createOrUpdateSubscription(
      provider,
      isTrailing,
      identifier,
      '',
      totalChannels,
      billing,
      period,
      cancelAt,
      undefined,
      { id: organizationId }
    );
    await this.disableOverNetworkLimit(billing, organizationId);
    return saved;
  }

  getSubscriptionByIdentifier(identifier: string) {
    return this._subscriptionRepository.getSubscriptionByIdentifier(identifier);
  }

  // For work that is metered (minutes) and outlives a single call, so it can't
  // be wrapped in useCredit: the caller picks the id, charging twice is one
  // row, and the same id refunds it on failure
  chargeCredits(
    id: string,
    organizationId: string,
    type: string,
    credits: number
  ) {
    return this._subscriptionRepository.chargeCredits(
      id,
      organizationId,
      type,
      credits
    );
  }

  refundCredits(organizationId: string, id: string) {
    return this._subscriptionRepository.refundCredits(organizationId, id);
  }

  async getSubscription(organizationId: string) {
    return this._subscriptionRepository.getSubscription(organizationId);
  }

  currentPeriodStart(subscriptionCreatedAt: Date) {
    let date = dayjs(subscriptionCreatedAt);
    while (date.isBefore(dayjs())) {
      date = date.add(1, 'month');
    }

    return date.subtract(1, 'month');
  }

  async resetCredits(organizationId: string, type: string) {
    const subscription = await this._subscriptionRepository.getSubscription(
      organizationId
    );

    if (!subscription) {
      return null;
    }

    const { count } = await this._subscriptionRepository.deleteCreditsFrom(
      organizationId,
      this.currentPeriodStart(subscription.createdAt),
      type
    );

    return { deleted: count };
  }

  async grantCredits(
    organizationId: string,
    credits: { ai_images: number; ai_videos: number; clipping_minutes?: number }
  ) {
    const subscription = await this._subscriptionRepository.getSubscription(
      organizationId
    );

    if (!subscription) {
      return null;
    }

    const grants = (['ai_images', 'ai_videos', 'clipping_minutes'] as const)
      .filter((type) => (credits[type] || 0) > 0)
      .map((type) => ({ type, credits: credits[type] || 0 }));

    if (grants.length) {
      await this._subscriptionRepository.grantCredits(organizationId, grants);
    }

    return this.getGrantedCredits(organizationId);
  }

  async getGrantedCredits(organizationId: string) {
    const subscription = await this._subscriptionRepository.getSubscription(
      organizationId
    );

    if (!subscription) {
      return {
        ai_images: 0,
        ai_videos: 0,
        clipping_minutes: 0,
        periodStart: null,
      };
    }

    const from = this.currentPeriodStart(subscription.createdAt);
    const [ai_images, ai_videos, clipping_minutes] = await Promise.all(
      (['ai_images', 'ai_videos', 'clipping_minutes'] as const).map((type) =>
        this._subscriptionRepository.getGrantedCreditsFrom(
          organizationId,
          from,
          type
        )
      )
    );

    return {
      ai_images,
      ai_videos,
      clipping_minutes,
      periodStart: from.toDate(),
    };
  }

  linkCreditsToMedia(organizationId: string, ids: string[], mediaId: string) {
    return this._subscriptionRepository.updateCreditsUsage(organizationId, ids, {
      mediaId,
    });
  }

  setCreditSource(organizationId: string, id: string, source: string) {
    return this._subscriptionRepository.updateCreditsUsage(
      organizationId,
      [id],
      { source }
    );
  }

  // page 0 is the current period, each next page is the period before it
  async getCreditsUsage(organizationId: string, page: number) {
    const subscription = await this._subscriptionRepository.getSubscription(
      organizationId
    );

    if (!subscription) {
      return null;
    }

    const current = this.currentPeriodStart(subscription.createdAt);
    const from = current.subtract(page, 'month');
    const to = page ? current.subtract(page - 1, 'month') : undefined;

    const [rows, hasMore] = await Promise.all([
      this._subscriptionRepository.getCreditsUsage(organizationId, from, to),
      this._subscriptionRepository.hasCreditsBefore(organizationId, from),
    ]);

    const [media, clippings] = await Promise.all([
      this._subscriptionRepository.getMediaPaths(
        organizationId,
        rows.filter((row) => row.mediaId).map((row) => row.mediaId!)
      ),
      this._subscriptionRepository.getClippingsClips(
        organizationId,
        rows
          .filter((row) => row.type === 'clipping_minutes' && row.credits > 0)
          .map((row) => row.id)
      ),
    ]);

    return {
      from: from.toDate(),
      to: to?.toDate() || null,
      hasMore,
      rows: rows.map((row) => ({
        id: row.id,
        type: row.type,
        credits: row.credits,
        createdAt: row.createdAt,
        source: row.source,
        path: media.find((p) => p.id === row.mediaId)?.path || null,
        clips:
          row.type === 'clipping_minutes' && row.credits > 0
            ? clippings.find((p) => p.id === row.id)?.clips || []
            : null,
      })),
    };
  }

  private async creditsLimit(organization: Organization, checkType: string) {
    // @ts-ignore
    const subscriptionTier = organization?.subscription?.subscriptionTier;
    // without a plan, the trial counts as its tier until it ends
    const trial = !subscriptionTier && isInTrial(organization);
    const type = subscriptionTier || (trial ? TRIAL_TIER : 'FREE');

    if (type === 'FREE') {
      return null;
    }

    // an organization resolved by its API key comes without the subscription dates
    const createdAt = trial
      ? undefined
      : // @ts-ignore
        organization.subscription.createdAt ||
        (await this._subscriptionRepository.getSubscription(organization.id))
          ?.createdAt;

    return {
      from: trial
        ? dayjs(trialStartedAt(organization))
        : this.currentPeriodStart(createdAt),
      max:
        checkType === 'ai_images'
          ? pricing[type].image_generation_count
          : checkType === 'clipping_minutes'
          ? pricing[type].clipping_minutes
          : pricing[type].generate_videos,
    };
  }

  async checkCredits(organization: Organization, checkType = 'ai_images') {
    const limit = await this.creditsLimit(organization, checkType);

    if (!limit) {
      return { credits: 0 };
    }

    const totalUse = await this._subscriptionRepository.getCreditsFrom(
      organization.id,
      limit.from,
      checkType
    );

    return {
      credits: limit.max - totalUse,
    };
  }

  async addSubscription(
    orgId: string,
    userId: string,
    subscription: any,
    provider: string,
    endsAt: Date | null = null
  ) {
    await this._subscriptionRepository.setCustomerId(orgId, userId);
    return this.createOrUpdateSubscription(
      provider,
      false,
      makeId(5),
      userId,
      pricing[subscription].channel!,
      subscription,
      'MONTHLY',
      // shown to the client as the end of the plan
      endsAt && dayjs(endsAt).unix(),
      undefined,
      orgId,
      endsAt
    );
  }
}
