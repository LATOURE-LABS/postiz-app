import { Ability, AbilityBuilder, AbilityClass } from '@casl/ability';
import { Injectable } from '@nestjs/common';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import dayjs from 'dayjs';
import { WebhooksService } from '@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service';
import { AiUsageService } from '@gitroom/nestjs-libraries/database/prisma/ai-usage/ai-usage.service';
import { AuthorizationActions, Sections } from './permission.exception.class';
import {
  arePlansEnforced,
  currentTier,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/trial';

export type AppAbility = Ability<[AuthorizationActions, Sections]>;

@Injectable()
export class PermissionsService {
  constructor(
    private _subscriptionService: SubscriptionService,
    private _postsService: PostsService,
    private _integrationService: IntegrationService,
    private _webhooksService: WebhooksService,
    private _aiUsageService: AiUsageService
  ) {}
  async getPackageOptions(orgId: string) {
    const subscription =
      await this._subscriptionService.getSubscriptionByOrganizationId(orgId);

    const tier = currentTier(
      subscription?.subscriptionTier,
      !subscription && (await this._subscriptionService.isInTrial(orgId)),
      'PRO'
    );

    // a subscription carries its own channel count, a trial has none
    const { channel, ...all } = pricing[tier];
    return {
      subscription,
      options: {
        ...all,
        ...{ channel: tier === 'FREE' || !subscription ? channel : -10 },
      },
    };
  }

  // The active channels of one network: a plan of N brands takes N of each
  private sameNetwork(
    channels: { disabled: boolean; refreshNeeded: boolean; providerIdentifier: string }[],
    provider: string
  ) {
    return channels.filter(
      (f) => !f.disabled && !f.refreshNeeded && f.providerIdentifier === provider
    ).length;
  }

  // Whether the channel `channelId` (or a new one when omitted) can go into
  // the brand `customer` (name or id): a brand already in use always can, a
  // new one only while the plan has brands left. A brand counts once an
  // active channel is in it (brands cannot be deleted, an emptied one must
  // not hold a slot), the moving channel's current brand left aside.
  async canUseBrand(orgId: string, customer: string, channelId?: string) {
    if (!customer || !arePlansEnforced()) {
      return true;
    }
    const { inUse, limit } = await this.brandsUsage(orgId, channelId);
    if (limit === undefined) {
      return true;
    }
    const target = (await this._integrationService.customers(orgId)).find(
      (c) =>
        c.id === customer || c.name.toLowerCase() === customer.toLowerCase()
    );
    return (!!target && inUse.has(target.id)) || inUse.size < limit;
  }

  // Whether one more brand fits in the plan (a brand created without channels)
  async canAddBrand(orgId: string) {
    const { inUse, limit } = await this.brandsUsage(orgId);
    return limit === undefined || inUse.size < limit;
  }

  // The brands in use (an active channel is in them), `channelId` left aside,
  // and how many the plan allows: undefined when brands are not counted
  async brandsUsage(orgId: string, channelId?: string) {
    const inUse = new Set(
      (await this._integrationService.getIntegrationsList(orgId))
        .filter((f) => !f.disabled && f.customerId && f.id !== channelId)
        .map((f) => f.customerId as string)
    );
    const limit = arePlansEnforced()
      ? (await this.getPackageOptions(orgId)).options.brands
      : undefined;
    return { inUse, limit };
  }

  // Re-enabling a disabled channel takes a slot like connecting a new one
  async canEnableChannel(
    orgId: string,
    channel: { id: string; providerIdentifier: string; customerId: string | null }
  ) {
    const ability = await this.check(
      orgId,
      new Date(),
      'USER',
      [[AuthorizationActions.Create, Sections.CHANNEL]],
      undefined,
      channel.providerIdentifier
    );
    return (
      ability.can(AuthorizationActions.Create, Sections.CHANNEL) &&
      (!channel.customerId ||
        (await this.canUseBrand(orgId, channel.customerId, channel.id)))
    );
  }

  // how many more channels the plan takes, counted like the CHANNEL check
  // below (of `provider` when given); undefined when there is no limit
  async channelsLeft(orgId: string, provider?: string) {
    if (!arePlansEnforced()) {
      return undefined;
    }
    const { subscription, options } = await this.getPackageOptions(orgId);
    const channels = await this._integrationService.getIntegrationsList(orgId);
    const used = channels.filter((f) => !f.refreshNeeded).length;
    const left =
      Math.max(options.channel || 0, subscription?.totalChannels || 0) - used;
    return provider && options.brands !== undefined
      ? Math.min(left, options.brands - this.sameNetwork(channels, provider))
      : left;
  }

  // `provider` is the network of a channel about to be connected: a plan of N
  // brands takes at most N accounts of each network
  async check(
    orgId: string,
    created_at: Date,
    permission: 'USER' | 'ADMIN' | 'SUPERADMIN',
    requestedPermission: Array<[AuthorizationActions, Sections]>,
    refreshChannelId?: string,
    provider?: string
  ) {
    const { can, build } = new AbilityBuilder<
      Ability<[AuthorizationActions, Sections]>
    >(Ability as AbilityClass<AppAbility>);

    if (
      requestedPermission.length === 0 ||
      !arePlansEnforced()
    ) {
      for (const [action, section] of requestedPermission) {
        can(action, section);
      }
      return build({
        detectSubjectType: (item) =>
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          item.constructor,
      });
    }

    const { subscription, options } = await this.getPackageOptions(orgId);
    for (const [action, section] of requestedPermission) {
      // check for the amount of channels
      if (section === Sections.CHANNEL) {
        // Refreshing an existing channel doesn't add a new one, so skip the limit check
        // but only if the channel actually belongs to this org
        if (refreshChannelId) {
          const existingIntegration =
            await this._integrationService.getIntegrationByInternalId(
              orgId,
              refreshChannelId
            );
          if (existingIntegration) {
            can(action, section);
            continue;
          }
        }

        const channels = await this._integrationService.getIntegrationsList(
          orgId
        );
        const totalChannels = channels.filter((f) => !f.refreshNeeded).length;

        if (
          ((options.channel && options.channel > totalChannels) ||
            (subscription?.totalChannels || 0) > totalChannels) &&
          (options.brands === undefined ||
            !provider ||
            this.sameNetwork(channels, provider) < options.brands)
        ) {
          can(action, section);
          continue;
        }
      }

      if (section === Sections.WEBHOOKS) {
        const totalWebhooks = await this._webhooksService.getTotal(orgId);
        if (totalWebhooks < options.webhooks) {
          can(AuthorizationActions.Create, section);
          continue;
        }
      }

      // check for posts per month
      if (section === Sections.POSTS_PER_MONTH) {
        const createdAt =
          (await this._subscriptionService.getSubscription(orgId))?.createdAt ||
          created_at;
        const totalMonthPast = Math.abs(
          dayjs(createdAt).diff(dayjs(), 'month')
        );
        const checkFrom = dayjs(createdAt).add(totalMonthPast, 'month');
        const count = await this._postsService.countPostsFromDay(
          orgId,
          checkFrom.toDate()
        );

        if (count < options.posts_per_month) {
          can(action, section);
          continue;
        }
      }

      if (section === Sections.TEAM_MEMBERS && options.team_members) {
        can(action, section);
        continue;
      }

      if (
        section === Sections.ADMIN &&
        ['ADMIN', 'SUPERADMIN'].includes(permission)
      ) {
        can(action, section);
        continue;
      }

      if (
        section === Sections.COMMUNITY_FEATURES &&
        options.community_features
      ) {
        can(action, section);
        continue;
      }

      if (
        section === Sections.FEATURED_BY_GITROOM &&
        options.featured_by_gitroom
      ) {
        can(action, section);
        continue;
      }

      // AI credits left this period (AiUsageService), on top of the plan's AI
      if (
        section === Sections.AI_CREDITS &&
        options.ai &&
        (await this._aiUsageService.hasCredits(orgId))
      ) {
        can(action, section);
        continue;
      }

      if (section === Sections.AI && options.ai) {
        can(action, section);
        continue;
      }

      if (
        section === Sections.IMPORT_FROM_CHANNELS &&
        options.import_from_channels
      ) {
        can(action, section);
      }
    }

    return build({
      detectSubjectType: (item) =>
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        item.constructor,
    });
  }
}
