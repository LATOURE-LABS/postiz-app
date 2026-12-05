import {
  Body,
  Controller,
  Delete,
  Headers,
  HttpCode,
  HttpException,
  Param,
  Put,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import dayjs from 'dayjs';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { EXTERNAL_PROVIDER } from '@gitroom/nestjs-libraries/services/payment/payment.providers';
import { isValidExternalBillingKey } from '@gitroom/nestjs-libraries/services/payment/external/external.billing';
import { ExternalPlanDto } from '@gitroom/nestjs-libraries/dtos/billing/external.plan.dto';

// Server-to-server routes of an external billing service: set or remove an
// organization's plan. Protected by the x-billing-key header
// (EXTERNAL_BILLING_KEY); the plan is applied with the same subscription
// service as the back office (channels, team members, brand limits).
@ApiTags('Billing')
@Controller('/public/billing')
export class ExternalBillingController {
  constructor(
    private _subscriptionService: SubscriptionService,
    private _organizationService: OrganizationService
  ) {}

  private async check(key: string | undefined, organizationId: string) {
    if (!isValidExternalBillingKey(key)) {
      throw new HttpException('Unauthorized', 401);
    }
    const organization = await this._organizationService.getOrgById(organizationId);
    if (!organization) {
      throw new HttpException('Organization not found', 404);
    }
  }

  @Put('/organizations/:org/plan')
  async setPlan(
    @Headers('x-billing-key') key: string | undefined,
    @Param('org') organizationId: string,
    @Body() body: ExternalPlanDto
  ) {
    await this.check(key, organizationId);

    if (!(await this._subscriptionService.takeOverSubscription(organizationId, EXTERNAL_PROVIDER))) {
      throw new HttpException('The organization has a lifetime plan', 409);
    }

    await this._subscriptionService.createOrUpdateSubscriptionByOrg(
      false,
      organizationId,
      EXTERNAL_PROVIDER,
      EXTERNAL_PROVIDER,
      pricing[body.tier].channel!,
      body.tier,
      body.period,
      body.endsAt ? dayjs(body.endsAt).unix() : null
    );

    const subscription =
      await this._subscriptionService.getSubscriptionByOrganizationId(organizationId);
    if (
      subscription?.provider !== EXTERNAL_PROVIDER ||
      subscription.subscriptionTier !== body.tier
    ) {
      throw new HttpException('The plan could not be set', 500);
    }
    return {
      organizationId,
      tier: subscription.subscriptionTier,
      period: subscription.period,
      endsAt: subscription.cancelAt,
    };
  }

  @Delete('/organizations/:org/plan')
  @HttpCode(200)
  async removePlan(
    @Headers('x-billing-key') key: string | undefined,
    @Param('org') organizationId: string
  ) {
    await this.check(key, organizationId);
    // only a plan this service set: a lifetime or hand-given plan stays
    await this._subscriptionService.deleteSubscriptionByOrgId(
      organizationId,
      EXTERNAL_PROVIDER
    );
    return { organizationId, removed: true };
  }
}
