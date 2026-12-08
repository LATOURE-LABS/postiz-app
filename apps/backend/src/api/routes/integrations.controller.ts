import dayjs from 'dayjs';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { Organization, User } from '@prisma/client';
import { IntegrationFunctionDto } from '@gitroom/nestjs-libraries/dtos/integrations/integration.function.dto';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import {
  currentTier,
  isInTrial,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/trial';
import { ApiTags } from '@nestjs/swagger';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { IntegrationTimeDto } from '@gitroom/nestjs-libraries/dtos/integrations/integration.time.dto';
import { IntegrationNameDto } from '@gitroom/nestjs-libraries/dtos/integrations/integration.name.dto';
import { CustomerNameDto } from '@gitroom/nestjs-libraries/dtos/integrations/customer.name.dto';
import { CustomerVoiceDto } from '@gitroom/nestjs-libraries/dtos/integrations/customer.voice.dto';
import { PlugDto } from '@gitroom/nestjs-libraries/dtos/plugs/plug.dto';
import {
  Disconnect,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

import { timer } from '@gitroom/helpers/utils/timer';
import { TelegramProvider } from '@gitroom/nestjs-libraries/integrations/social/telegram.provider';
import { MoltbookProvider } from '@gitroom/nestjs-libraries/integrations/social/moltbook.provider';
import {
  AuthorizationActions,
  Sections,
  SubscriptionException,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { uniqBy } from 'lodash';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import { AutomationService } from '@gitroom/nestjs-libraries/database/prisma/automations/automation.service';
import { PermissionsService } from '@gitroom/backend/services/auth/permissions/permissions.service';
import {
  BrandActor,
  BrandNeed,
  CustomerAccessService,
} from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.service';

@ApiTags('Integrations')
@Controller('/integrations')
export class IntegrationsController {
  constructor(
    private _integrationManager: IntegrationManager,
    private _integrationService: IntegrationService,
    private _postService: PostsService,
    private _refreshIntegrationService: RefreshIntegrationService,
    private _automationService: AutomationService,
    private _permissionsService: PermissionsService,
    private _customerAccessService: CustomerAccessService
  ) {}

  // the member's access to the customer of the channel
  private checkChannel(actor: BrandActor, id: string, need: BrandNeed) {
    return this._customerAccessService.checkChannels(actor, [id], need);
  }

  @Post('/provider/:id/connect')
  @CheckPolicies([AuthorizationActions.Create, Sections.CHANNEL])
  async saveProviderPage(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: any
  ) {
    await this.checkChannel({ org, user }, id, 'publish');
    if (Array.isArray(body?.pages)) {
      return this._integrationService.saveProviderPages(
        org.id,
        id,
        body.pages,
        async (provider: string) =>
          (
            await this._permissionsService.check(
              org.id,
              org.createdAt,
              'USER',
              [[AuthorizationActions.Create, Sections.CHANNEL]],
              undefined,
              provider
            )
          ).can(AuthorizationActions.Create, Sections.CHANNEL)
      );
    }
    return this._integrationService.saveProviderPage(org.id, id, body);
  }

  @Get('/:identifier/internal-plugs')
  getInternalPlugs(@Param('identifier') identifier: string) {
    return this._integrationManager.getInternalPlugs(identifier);
  }

  // customers are the brands plans are counted in
  private async checkBrand(orgId: string, customer: string, channelId: string) {
    if (
      !(await this._permissionsService.canUseBrand(orgId, customer, channelId))
    ) {
      throw new SubscriptionException({
        section: Sections.BRANDS,
        action: AuthorizationActions.Create,
      });
    }
  }

  @Get('/customers')
  async getCustomers(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User
  ) {
    return this._customerAccessService.visible(
      await this._customerAccessService.brands({ org, user }),
      await this._integrationService.customersWithVoice(org.id),
      (customer) => customer.id
    );
  }

  // how the AI writes for the customer, null removes it
  @Put('/customers/:id/voice')
  async updateCustomerVoice(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: CustomerVoiceDto
  ) {
    await this._customerAccessService.checkCustomer(
      { org, user },
      id,
      'publish'
    );
    return this._integrationService.updateCustomerVoice(
      org.id,
      id,
      body.voice
    );
  }

  // a customer before any channel is connected to it
  @Post('/customers')
  async createCustomer(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: CustomerNameDto
  ) {
    // a member limited to some customers can't add one
    await this._customerAccessService.checkNotLimited({ org, user });
    if (!(await this._permissionsService.canAddBrand(org.id))) {
      throw new SubscriptionException({
        section: Sections.BRANDS,
        action: AuthorizationActions.Create,
      });
    }
    return this._integrationService.createCustomer(org.id, body.name);
  }

  @Put('/customers/:id')
  async updateCustomerName(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: CustomerNameDto
  ) {
    await this._customerAccessService.checkCustomer(
      { org, user },
      id,
      'publish'
    );
    return this._integrationService.updateCustomerName(org.id, id, body.name);
  }

  // its channels stay connected without customer, posts are not touched
  @Delete('/customers/:id')
  async deleteCustomer(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    await this._customerAccessService.checkCustomer(
      { org, user },
      id,
      'publish'
    );
    return this._integrationService.deleteCustomer(org.id, id);
  }

  @Put('/:id/group')
  async updateIntegrationGroup(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: { group: string }
  ) {
    await this.checkChannel({ org, user }, id, 'publish');
    if (body.group) {
      await this._customerAccessService.checkCustomer(
        { org, user },
        body.group,
        'publish'
      );
    }
    await this.checkBrand(org.id, body.group, id);
    return this._integrationService.updateIntegrationGroup(
      org.id,
      id,
      body.group
    );
  }

  // by name, it can create a customer: not for a member limited to some
  @Put('/:id/customer-name')
  async updateOnCustomerName(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: { name: string }
  ) {
    await this._customerAccessService.checkNotLimited({ org, user });
    await this.checkBrand(org.id, body.name, id);
    return this._integrationService.updateOnCustomerName(org.id, id, body.name);
  }

  @Put('/:id/custom-name')
  async updateCustomName(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: IntegrationNameDto
  ) {
    await this.checkChannel({ org, user }, id, 'publish');
    return this._integrationService.updateCustomName(org.id, id, body.name);
  }

  @Get('/list')
  async getIntegrationList(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User
  ) {
    const all = await this._integrationService.getIntegrationsList(org.id);
    // a member limited to some customers sees only their channels
    const list = this._customerAccessService.visible(
      await this._customerAccessService.brands({ org, user }),
      all,
      (channel) => channel.customerId
    );

    // the permissions of channels connected before they were saved, read in
    // the background: the next load has them
    this._integrationService.fillMissingScopes(org.id, all).catch(() => {});

    return {
      integrations: await Promise.all(
        list.map(async (p) => {
          const findIntegration = this._integrationManager.getSocialIntegration(
            p.providerIdentifier
          );
          return {
            name: p.customName || p.name,
            originalName: p.name,
            id: p.id,
            internalId: p.internalId,
            disabled: p.disabled,
            editor: findIntegration.editor,
            stripLinks: !!findIntegration?.stripLinks?.(),
            picture: p.picture || '/no-picture.jpg',
            identifier: p.providerIdentifier,
            inBetweenSteps: this._integrationService.needsPageSelection(
              p,
              findIntegration
            ),
            refreshNeeded: p.refreshNeeded,
            isCustomFields: !!findIntegration.customFields,
            isChromeExtension: !!findIntegration.isChromeExtension,
            ...(findIntegration.customFields
              ? { customFields: await findIntegration.customFields() }
              : {}),
            display: p.profile,
            type: p.type,
            time: JSON.parse(p.postingTimes),
            changeProfilePicture: !!findIntegration?.changeProfilePicture,
            changeNickName: !!findIntegration?.changeNickname,
            analyticsDays: findIntegration?.analyticsDays?.() || [],
            customer: p.customer,
            additionalSettings: p.additionalSettings || '[]',
            // the automation actions this channel's permissions allow
            automations: this._automationService.channelActions(p),
          };
        })
      ),
    };
  }

  @Post('/:id/settings')
  async updateProviderSettings(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body('additionalSettings') body: string
  ) {
    await this.checkChannel({ org, user }, id, 'publish');
    if (typeof body !== 'string') {
      throw new Error('Invalid body');
    }

    await this._integrationService.updateProviderSettings(org.id, id, body);
  }
  @Post('/:id/nickname')
  async setNickname(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: { name: string; picture: string }
  ) {
    await this.checkChannel({ org, user }, id, 'publish');
    const integration = await this._integrationService.getIntegrationById(
      org.id,
      id
    );
    if (!integration) {
      throw new Error('Invalid integration');
    }

    const manager = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );
    if (!manager.changeProfilePicture && !manager.changeNickname) {
      throw new Error('Invalid integration');
    }

    const { url } = manager.changeProfilePicture
      ? await manager.changeProfilePicture(
          integration.internalId,
          integration.token,
          body.picture
        )
      : { url: '' };

    const { name } = manager.changeNickname
      ? await manager.changeNickname(
          integration.internalId,
          integration.token,
          body.name
        )
      : { name: '' };

    return this._integrationService.updateNameAndUrl(id, name, url);
  }

  @Get('/:id')
  getSingleIntegration(
    @Param('id') id: string,
    @Query('order') order: string,
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization
  ) {
    return this._integrationService.getIntegrationForOrder(
      id,
      order,
      user.id,
      org.id
    );
  }

  @Get('/social/:integration')
  @CheckPolicies([AuthorizationActions.Create, Sections.CHANNEL])
  async getIntegrationUrl(
    @Param('integration') integration: string,
    @Query('refresh') refresh: string,
    @Query('externalUrl') externalUrl: string,
    @Query('redirectUrl') redirectUrl: string,
    @Query('onboarding') onboarding: string,
    @GetOrgFromRequest() org: Organization
  ) {
    if (
      !this._integrationManager
        .getAllowedSocialsIntegrations()
        .includes(integration) ||
      !(await this._integrationService.canStartConnection(
        org.id,
        integration,
        refresh
      ))
    ) {
      throw new Error('Integration not allowed');
    }

    // A provider migrated via MIGRATE_PROVIDERS reconnects through its target
    // provider's OAuth: the callback lands on the target and the channel is
    // migrated in place (see migrateIntegration).
    const migrateTo = refresh
      ? this._integrationManager.getMigrationTarget(integration)
      : undefined;

    const integrationProvider = this._integrationManager.getSocialIntegration(
      migrateTo || integration
    );

    if (integrationProvider.externalUrl && !externalUrl) {
      throw new Error('Missing external url');
    }

    try {
      const getExternalUrl = integrationProvider.externalUrl
        ? {
            ...(await integrationProvider.externalUrl(externalUrl)),
            instanceUrl: externalUrl,
          }
        : undefined;

      const { codeVerifier, state, url } =
        await integrationProvider.generateAuthUrl(getExternalUrl);

      if (refresh) {
        await ioRedis.set(`refresh:${state}`, refresh, 'EX', 3600);
      }

      if (onboarding === 'true') {
        await ioRedis.set(`onboarding:${state}`, 'true', 'EX', 3600);
      }

      if (redirectUrl) {
        await ioRedis.set(`redirect:${state}`, redirectUrl, 'EX', 3600);
      }

      await ioRedis.set(`organization:${state}`, org.id, 'EX', 3600);
      await ioRedis.set(`login:${state}`, codeVerifier, 'EX', 3600);
      await ioRedis.set(
        `external:${state}`,
        JSON.stringify(getExternalUrl),
        'EX',
        3600
      );

      return { url };
    } catch (err) {
      return { err: true };
    }
  }

  @Post('/:id/time')
  async setTime(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: IntegrationTimeDto
  ) {
    await this.checkChannel({ org, user }, id, 'publish');
    return this._integrationService.setTimes(org.id, id, body);
  }

  @Post('/mentions')
  async mentions(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: IntegrationFunctionDto
  ) {
    await this.checkChannel({ org, user }, body.id, 'read');
    const getIntegration = await this._integrationService.getIntegrationById(
      org.id,
      body.id
    );
    if (!getIntegration) {
      throw new Error('Invalid integration');
    }

    let newList: any[] | { none: true } = [];
    try {
      newList =
        (await this.functionIntegration(org, user, {
          ...body,
          name: 'mention',
        })) ||
        [];
    } catch (err) {
      console.log(err);
    }

    if (!Array.isArray(newList) && newList?.none) {
      return newList;
    }

    const list = await this._integrationService.getMentions(
      getIntegration.providerIdentifier,
      body?.data?.query
    );

    if (Array.isArray(newList) && newList.length) {
      await this._integrationService.insertMentions(
        getIntegration.providerIdentifier,
        newList
          .map((p: any) => ({
            name: p.label || '',
            username: p.id || '',
            image: p.image || '',
            doNotCache: p.doNotCache || false,
          }))
          .filter((f: any) => f.name && !f.doNotCache)
      );
    }

    return uniqBy(
      [
        ...list.map((p) => ({
          id: p.username,
          image: p.image,
          label: p.name,
        })),
        ...(newList as any[]),
      ],
      (p) => p.id
    ).filter((f) => f.label && f.id);
  }

  @Post('/function')
  async functionIntegration(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: IntegrationFunctionDto
  ): Promise<any> {
    await this.checkChannel({ org, user }, body.id, 'read');
    const getIntegration = await this._integrationService.getIntegrationById(
      org.id,
      body.id
    );
    if (!getIntegration) {
      throw new Error('Invalid integration');
    }

    const integrationProvider = this._integrationManager.getSocialIntegration(
      getIntegration.providerIdentifier
    );
    if (!integrationProvider) {
      throw new Error('Invalid provider');
    }

    // Only for a channel that still has to select its page: other channels
    // post fine past the stored expiration, a failed refresh would flag them.
    if (
      this._integrationService.needsPageSelection(
        getIntegration,
        integrationProvider
      ) &&
      dayjs(getIntegration.tokenExpiration).isBefore(dayjs())
    ) {
      const data = await this._refreshIntegrationService.refresh(
        getIntegration
      );

      if (!data) {
        return false;
      }

      getIntegration.token = data.accessToken;
      getIntegration.refreshToken = data.refreshToken;

      if (integrationProvider.refreshWait) {
        await timer(10000);
      }
    }

    if (
      this._integrationManager.isDashboardCallable(
        integrationProvider,
        body.name
      )
    ) {
      try {
        // @ts-ignore
        const load = await integrationProvider[body.name](
          getIntegration.token,
          body.data,
          getIntegration.internalId,
          getIntegration
        );

        return load;
      } catch (err) {
        // The platform will keep rejecting this channel until the user
        // re-connects it: mark it as needing a refresh instead of retrying.
        if (err instanceof Disconnect) {
          await this._integrationService.disconnectChannel(
            org.id,
            getIntegration
          );
          return false;
        }

        if (err instanceof RefreshToken) {
          const data = await this._refreshIntegrationService.refresh(
            getIntegration
          );

          if (!data) {
            return;
          }

          const { accessToken } = data;

          if (accessToken) {
            if (integrationProvider.refreshWait) {
              await timer(10000);
            }
            return this.functionIntegration(org, user, body);
          }

          return false;
        }

        return false;
      }
    }
    throw new Error('Function not found');
  }

  @Post('/disable')
  async disableChannel(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body('id') id: string
  ) {
    await this.checkChannel({ org, user }, id, 'publish');
    return this._integrationService.disableChannel(org.id, id);
  }

  @Post('/enable')
  async enableChannel(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body('id') id: string
  ) {
    await this.checkChannel({ org, user }, id, 'publish');
    const channel = (
      await this._integrationService.getIntegrationsList(org.id)
    ).find((f) => f.id === id);
    if (
      channel &&
      !(await this._permissionsService.canEnableChannel(org.id, channel))
    ) {
      throw new SubscriptionException({
        section: Sections.CHANNEL,
        action: AuthorizationActions.Create,
      });
    }
    return this._integrationService.enableChannel(
      org.id,
      // @ts-ignore
      org?.subscription?.totalChannels ||
        pricing[currentTier(null, isInTrial(org), 'FREE')].channel,
      id
    );
  }

  @Delete('/')
  async deleteChannel(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body('id') id: string
  ) {
    await this.checkChannel({ org, user }, id, 'publish');
    const isTherePosts = await this._integrationService.getPostsForChannel(
      org.id,
      id
    );
    if (isTherePosts.length) {
      for (const post of isTherePosts) {
        this._postService.deletePost(org.id, post.group).catch((err) => {});
      }
    }

    return this._integrationService.deleteChannel(org.id, id);
  }

  @Get('/plug/list')
  async getPlugList() {
    return { plugs: this._integrationManager.getAllPlugs() };
  }

  @Get('/:id/plugs')
  async getPlugsByIntegrationId(
    @Param('id') id: string,
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User
  ) {
    await this.checkChannel({ org, user }, id, 'read');
    return this._integrationService.getPlugsByIntegrationId(org.id, id);
  }

  @Post('/:id/plugs')
  async postPlugsByIntegrationId(
    @Param('id') id: string,
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: PlugDto
  ) {
    await this.checkChannel({ org, user }, id, 'publish');
    return this._integrationService.createOrUpdatePlug(org.id, id, body);
  }

  @Put('/plugs/:id/activate')
  async changePlugActivation(
    @Param('id') id: string,
    @GetOrgFromRequest() org: Organization,
    @Body('status') status: boolean
  ) {
    return this._integrationService.changePlugActivation(org.id, id, status);
  }

  @Get('/telegram/updates')
  async getUpdates(@Query() query: { word: string; id?: number }) {
    return new TelegramProvider().getBotId(query);
  }

  @Post('/moltbook/register')
  async moltbookRegister(@Body() body: { name: string; description: string }) {
    try {
      const provider = new MoltbookProvider();
      const result = await provider.registerAgent(body.name, body.description);
      return {
        apiKey: result.api_key,
        claimUrl: result.claim_url,
        verificationCode: result.verification_code,
      };
    } catch (err: any) {
      return { error: err.message || 'Registration failed' };
    }
  }

  @Get('/moltbook/status')
  async moltbookStatus(@Query('apiKey') apiKey: string) {
    try {
      const provider = new MoltbookProvider();
      const result = await provider.checkAgentStatus(apiKey);
      return { claimed: result?.status === 'claimed' };
    } catch (err) {
      return { claimed: false };
    }
  }
}
