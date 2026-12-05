import { Ability, AbilityBuilder, AbilityClass } from '@casl/ability';
import { Injectable } from '@nestjs/common';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import dayjs from 'dayjs';
import { WebhooksService } from '@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service';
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
    private _webhooksService: WebhooksService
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

  // A brand counts once an active channel is in it: brands cannot be deleted,
  // so an emptied one must not hold a slot of the plan
  private async brandsInUse(orgId: string) {
    return new Set(
      (await this._integrationService.getIntegrationsList(orgId))
        .filter((f) => !f.disabled && f.customerId)
        .map((f) => f.customerId as string)
    );
  }

  // Whether a channel can be moved into the brand named `customerName`: one
  // already in use always can, a new one only while the plan has brands left
  async canUseBrand(orgId: string, customerName: string) {
    if (!customerName) {
      return true;
    }
    const inUse = await this.brandsInUse(orgId);
    const target = (await this._integrationService.customers(orgId)).find(
      (c) => c.name === customerName || c.id === customerName
    );
    if (target && inUse.has(target.id)) {
      return true;
    }
    return (
      await this.check(orgId, new Date(), 'USER', [
        [AuthorizationActions.Create, Sections.BRANDS],
      ])
    ).can(AuthorizationActions.Create, Sections.BRANDS);
  }

  // how many more channels the plan takes, counted like the CHANNEL check
  // below; undefined when there is no limit
  async channelsLeft(orgId: string) {
    if (!arePlansEnforced()) {
      return undefined;
    }
    const { subscription, options } = await this.getPackageOptions(orgId);
    const used = (
      await this._integrationService.getIntegrationsList(orgId)
    ).filter((f) => !f.refreshNeeded).length;
    return (
      Math.max(options.channel || 0, subscription?.totalChannels || 0) - used
    );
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

        const sameNetwork = channels.filter(
          (f) => !f.disabled && f.providerIdentifier === provider
        ).length;

        if (
          ((options.channel && options.channel > totalChannels) ||
            (subscription?.totalChannels || 0) > totalChannels) &&
          (options.brands === undefined ||
            !provider ||
            sameNetwork < options.brands)
        ) {
          can(action, section);
          continue;
        }
      }

      // a new brand (a customer the channels are grouped under)
      if (section === Sections.BRANDS) {
        if (
          options.brands === undefined ||
          (await this.brandsInUse(orgId)).size < options.brands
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
