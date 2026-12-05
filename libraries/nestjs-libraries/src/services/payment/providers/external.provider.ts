import { HttpException } from '@nestjs/common';
import dayjs from 'dayjs';
import {
  PaymentInvoice,
  PaymentPlatform,
  PaymentProvider,
  PaymentProviderAbstract,
} from '@gitroom/nestjs-libraries/services/payment/payment.provider.interface';
import { EXTERNAL_PROVIDER } from '@gitroom/nestjs-libraries/services/payment/payment.providers';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { BillingSubscribeDto } from '@gitroom/nestjs-libraries/dtos/billing/billing.subscribe.dto';
import { externalCheckoutUrl } from '@gitroom/nestjs-libraries/services/payment/external/external.billing';

// Plans set by an external billing service (external.billing.ts). The
// service owns checkout, renewals and the payment history; here a plan is a
// subscription row whose provider is "external", set and removed through
// /public/billing/organizations/:org/plan. This provider only keeps the
// billing routes working for those organizations.
@PaymentProvider({ provider: EXTERNAL_PROVIDER })
export class ExternalBillingProvider extends PaymentProviderAbstract {
  platform: PaymentPlatform = 'web';

  constructor(
    private _subscriptionService: SubscriptionService,
    private _usersService: UsersService
  ) {
    super();
  }

  // The service talks to the app through its own routes, not a webhook here
  validateWebhook() {
    throw new HttpException('Not found', 404);
  }

  async processWebhook() {
    return { ok: true };
  }

  // Checkout happens on the external service
  override async subscribe(
    uniqueId: string,
    organizationId: string,
    userId: string,
    body: BillingSubscribeDto
  ) {
    const user = await this._usersService.getUserById(userId);
    const url = user
      ? externalCheckoutUrl(
          { org: organizationId, user: userId, email: user.email, name: user.name },
          { tier: body.billing, period: body.period }
        )
      : null;
    if (!url) {
      throw new HttpException('External billing is not configured', 400);
    }
    return { url };
  }

  override async getRenewalDate(organizationId: string) {
    const subscription =
      await this._subscriptionService.getSubscriptionByOrganizationId(
        organizationId
      );
    return {
      renewsAt: subscription?.cancelAt ? dayjs(subscription.cancelAt).unix() : null,
      trialing: false,
    };
  }

  override async checkSubscription(organizationId: string) {
    const subscription =
      await this._subscriptionService.getSubscriptionByOrganizationId(
        organizationId
      );
    return subscription?.provider === EXTERNAL_PROVIDER ? 1 : 0;
  }

  // Nothing renews here: the period ends when the service removes the plan
  override async setToCancel(organizationId: string) {
    const subscription =
      await this._subscriptionService.getSubscriptionByOrganizationId(
        organizationId
      );
    return {
      id: subscription?.id,
      cancel_at: subscription?.cancelAt
        ? dayjs(subscription.cancelAt).toISOString()
        : null,
      unchanged: true,
    };
  }

  override async cancelAllSubscriptions() {
    return { cancelled: 0 };
  }

  // Super admin: remove the plan now (the service keeps its own records)
  override async cancelSubscription(organizationId: string) {
    await this._subscriptionService.deleteSubscriptionByOrgId(
      organizationId,
      EXTERNAL_PROVIDER
    );
    return { cancelled: true };
  }

  // The payment history lives on the external service
  override async getInvoices(): Promise<PaymentInvoice[]> {
    return [];
  }

  override async getCharges(): Promise<unknown[]> {
    return [];
  }
}
