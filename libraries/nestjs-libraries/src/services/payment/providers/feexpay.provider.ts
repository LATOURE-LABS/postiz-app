import { HttpException } from '@nestjs/common';
import dayjs from 'dayjs';
import { randomUUID } from 'crypto';
import { BillingPayment, Organization } from '@prisma/client';
import {
  PaymentInvoice,
  PaymentPlatform,
  PaymentProvider,
  PaymentProviderAbstract,
} from '@gitroom/nestjs-libraries/services/payment/payment.provider.interface';
import { FEEXPAY_PROVIDER } from '@gitroom/nestjs-libraries/services/payment/payment.providers';
import { BillingSubscribeDto } from '@gitroom/nestjs-libraries/dtos/billing/billing.subscribe.dto';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { BillingPaymentsRepository } from '@gitroom/nestjs-libraries/database/prisma/billing-payments/billing-payments.repository';
import {
  pricing,
  PLAN_CURRENCY,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import {
  nextPrepaidPeriod,
  PaidPeriod,
  PaidTier,
  planPrice,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/prepaid';
import {
  FeexpayClient,
  feexpayConfigured,
  FeexpayStatus,
  normalizeFeexpayStatus,
} from '@gitroom/nestjs-libraries/services/payment/feexpay/feexpay.client';
import {
  findFeexpayChannel,
  normalizeFeexpayPhone,
} from '@gitroom/nestjs-libraries/services/payment/feexpay/feexpay.channels';
import { isValidFeexpaySignature } from '@gitroom/nestjs-libraries/services/payment/feexpay/feexpay.signature';

export interface FeexpayPayInput {
  // 'card' or a Mobile Money channel id (feexpay.channels.ts)
  method: string;
  phoneNumber: string;
  otp?: string;
  // card only
  city?: string;
  zip?: string;
  country?: string;
}

export interface FeexpayPaymentView {
  id: string;
  status: BillingPayment['status'];
  tier: string;
  period: string;
  amount: number;
  currency: string;
  method: string | null;
  failureReason: string | null;
  periodEnd: Date | null;
  redirectUrl?: string;
}

// FeexPay has no subscriptions: every payment buys one month or one year
// (prepaid.ts). A checkout is a BillingPayment row; the customer picks Mobile
// Money (a request pushed to their phone, or a payment_url for Wave, Orange
// CI, Djamo) or a card (FeexPay's hosted page). The status always comes from
// FeexPay's status API: the webhook, the polling of the payment page and the
// daily reconciliation only tell us which payment to re-check.
@PaymentProvider({ provider: FEEXPAY_PROVIDER })
export class FeexpayProvider extends PaymentProviderAbstract {
  platform: PaymentPlatform = 'web';
  private _client = new FeexpayClient();

  constructor(
    private _subscriptionService: SubscriptionService,
    private _usersService: UsersService,
    private _payments: BillingPaymentsRepository
  ) {
    super();
  }

  override isEnabled() {
    return feexpayConfigured();
  }

  // --- webhook --------------------------------------------------------------

  validateWebhook(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>
  ) {
    const secret = process.env.FEEXPAY_WEBHOOK_SECRET || '';
    if (!secret || !isValidFeexpaySignature(rawBody, headers, secret)) {
      throw new HttpException('Invalid FeexPay signature', 401);
    }
    return JSON.parse(rawBody.toString('utf8'));
  }

  async processWebhook(event: any) {
    // a sandbox event must never count as a real payment
    if (event?.env === 'sandbox' && !this.isSandbox()) {
      return { ok: true, ignored: 'sandbox' };
    }

    const payment =
      (event?.reference &&
        (await this._payments.getByReference(String(event.reference)))) ||
      (event?.callback_info?.paymentId &&
        (await this._payments.getById(String(event.callback_info.paymentId))));

    // payouts, history reports, other shops: nothing to do, answer 2xx so
    // FeexPay does not retry
    if (!payment || payment.provider !== FEEXPAY_PROVIDER) {
      return { ok: true };
    }

    await this.refreshPayment(payment);
    return { ok: true };
  }

  // --- checkout -------------------------------------------------------------

  // The checkout starts on our page, where the customer picks how to pay
  override async subscribe(
    uniqueId: string,
    organizationId: string,
    userId: string,
    body: BillingSubscribeDto
  ) {
    if (!feexpayConfigured()) {
      throw new HttpException('FeexPay is not configured', 400);
    }
    const payment = await this.createPayment(
      organizationId,
      userId,
      body.billing,
      body.period
    );
    return { url: `${process.env.FRONTEND_URL}/billing/pay/${payment.id}` };
  }

  createPayment(
    organizationId: string,
    userId: string | undefined,
    tier: PaidTier,
    period: PaidPeriod
  ) {
    if (!pricing[tier] || tier === ('FREE' as string)) {
      throw new HttpException('Unknown plan', 400);
    }
    return this._payments.create({
      organizationId,
      userId,
      provider: FEEXPAY_PROVIDER,
      tier,
      period,
      amount: planPrice(tier, period),
      currency: PLAN_CURRENCY,
    });
  }

  async getPayment(organizationId: string, paymentId: string) {
    const payment = await this._payments.getForOrganization(
      organizationId,
      paymentId
    );
    if (!payment || payment.provider !== FEEXPAY_PROVIDER) {
      throw new HttpException('Payment not found', 404);
    }
    return payment;
  }

  // Sends the payment request. A payment already sent (or paid) is not sent
  // again: a new row is created, so that two attempts the customer both
  // approves pay for two periods instead of one.
  async pay(
    organizationId: string,
    userId: string,
    paymentId: string,
    input: FeexpayPayInput
  ): Promise<FeexpayPaymentView> {
    let payment = await this.getPayment(organizationId, paymentId);

    if (payment.status === 'PENDING' || payment.status === 'SUCCESSFUL') {
      payment = await this.createPayment(
        organizationId,
        userId,
        payment.tier as PaidTier,
        payment.period as PaidPeriod
      );
    } else if (payment.status === 'FAILED') {
      payment = await this._payments.renewIdempotencyKey(
        payment.id,
        randomUUID()
      );
    }

    const user = await this._usersService.getUserById(userId);
    const [firstName, ...rest] = (user?.name || user?.email || 'Client')
      .trim()
      .split(/\s+/);
    const lastName = rest.join(' ') || firstName;
    const returnUrl = `${process.env.FRONTEND_URL}/billing/pay/${payment.id}`;
    const callbackInfo = { paymentId: payment.id, organizationId };
    // 40 characters at most, no special characters (FeexPay)
    const description = `Tamtam ${pricing[payment.tier]?.name || payment.tier} ${
      payment.period === 'YEARLY' ? 'annuel' : 'mensuel'
    }`
      .replace(/[^A-Za-z0-9 ]/g, '')
      .slice(0, 40);

    let response;
    let phoneNumber: string;
    if (input.method === 'card') {
      phoneNumber = (input.phoneNumber || '').replace(/[^\d+]/g, '');
      if (!user?.email || !phoneNumber || !input.city || !input.country) {
        throw new HttpException(
          'Email, phone number, city and country are required',
          400
        );
      }
      response = await this._client.initCard(
        {
          amount: payment.amount,
          currency: payment.currency,
          first_name: firstName,
          last_name: lastName,
          email: user.email,
          phoneNumber,
          city: input.city,
          // FeexPay requires a postal code; most addresses here have none
          zip: input.zip || '00000',
          country: input.country.toUpperCase(),
          description,
          callback_info: callbackInfo,
          return_url: returnUrl,
          cancel_url: returnUrl,
        },
        payment.idempotencyKey
      );
    } else {
      const channel = findFeexpayChannel(input.method);
      if (!channel) {
        throw new HttpException('Unknown payment method', 400);
      }
      phoneNumber = normalizeFeexpayPhone(channel, input.phoneNumber);
      if (phoneNumber.length <= channel.dialCode.length + 6) {
        throw new HttpException('Invalid phone number', 400);
      }
      if (channel.otp && !input.otp) {
        throw new HttpException('A one-time code is required', 400);
      }
      response = await this._client.requestToPay(
        channel.id,
        {
          amount: payment.amount,
          phoneNumber,
          description,
          first_name: firstName,
          last_name: lastName,
          ...(user?.email ? { email: user.email } : {}),
          ...(channel.otp ? { otp: input.otp } : {}),
          callback_info: callbackInfo,
          return_url: returnUrl,
          cancel_url: returnUrl,
        },
        payment.idempotencyKey
      );
    }

    if (!response?.reference) {
      await this._payments.markFailed(
        payment.id,
        response?.message || 'No reference returned by FeexPay'
      );
      throw new HttpException('The payment could not be started', 502);
    }

    payment = await this._payments.markPending(payment.id, {
      method: input.method,
      phoneNumber,
      reference: response.reference,
      checkoutUrl: response.payment_url || null,
    });

    // some channels answer with the final status right away (sandbox, Moov)
    const status = normalizeFeexpayStatus(response.status);
    if (status !== 'PENDING') {
      payment = await this.applyStatus(payment, status, response.message);
    }

    return this.view(payment, response.payment_url);
  }

  // Re-reads a pending payment from FeexPay and applies its status
  async refreshPayment(payment: BillingPayment) {
    if (payment.status !== 'PENDING' || !payment.reference) {
      return payment;
    }
    const remote = await this._client.getStatus(payment.reference);
    const status = normalizeFeexpayStatus(remote?.status);
    if (status === 'PENDING') {
      return payment;
    }
    if (
      status === 'SUCCESSFUL' &&
      remote.amount !== undefined &&
      Number(remote.amount) < payment.amount
    ) {
      console.error('feexpay_amount_mismatch', {
        payment_id: payment.id,
        expected: payment.amount,
        received: Number(remote.amount),
      });
      return this.applyStatus(payment, 'FAILED', 'Amount mismatch');
    }
    return this.applyStatus(payment, status, remote?.reason);
  }

  // For the payment page: when FeexPay cannot be reached the payment is
  // shown as it is (still pending), the next poll tries again
  async refresh(organizationId: string, paymentId: string) {
    const payment = await this.getPayment(organizationId, paymentId);
    try {
      return this.view(await this.refreshPayment(payment));
    } catch (err) {
      return this.view(payment);
    }
  }

  private async applyStatus(
    payment: BillingPayment,
    status: FeexpayStatus,
    reason?: string
  ): Promise<BillingPayment> {
    if (status === 'FAILED') {
      await this._payments.markFailed(payment.id, reason || null);
      return (await this._payments.getById(payment.id))!;
    }
    if (status !== 'SUCCESSFUL') {
      return payment;
    }

    const current =
      await this._subscriptionService.getSubscriptionByOrganizationId(
        payment.organizationId
      );
    const { start, end } = nextPrepaidPeriod(
      current && current.provider === FEEXPAY_PROVIDER && !current.deletedAt
        ? {
            tier: current.subscriptionTier,
            period: current.period,
            cancelAt: current.cancelAt,
          }
        : null,
      payment.tier as PaidTier,
      payment.period as PaidPeriod
    );

    // only the call that moves the payment to SUCCESSFUL extends the period
    if (
      !(await this._payments.markSuccessful(payment.id, {
        periodStart: start,
        periodEnd: end,
        paidAt: new Date(),
      }))
    ) {
      return (await this._payments.getById(payment.id))!;
    }

    // the row of a plan given by hand under a provider that is not set up
    // anymore (stripe before FeexPay), or of a removed plan, is taken over;
    // pay() refused any other provider (assertCanUseProvider)
    await this._subscriptionService.switchProvider(
      payment.organizationId,
      FEEXPAY_PROVIDER
    );

    await this._subscriptionService.createOrUpdateSubscriptionByOrg(
      false,
      payment.organizationId,
      FEEXPAY_PROVIDER,
      payment.id,
      pricing[payment.tier].channel!,
      payment.tier as PaidTier,
      payment.period as PaidPeriod,
      dayjs(end).unix()
    );

    console.log('feexpay_payment_successful', {
      payment_id: payment.id,
      organization_id: payment.organizationId,
      tier: payment.tier,
      period: payment.period,
      paid_until: end.toISOString(),
    });

    return (await this._payments.getById(payment.id))!;
  }

  private view(payment: BillingPayment, redirectUrl?: string): FeexpayPaymentView {
    return {
      id: payment.id,
      status: payment.status,
      tier: payment.tier,
      period: payment.period,
      amount: payment.amount,
      currency: payment.currency,
      method: payment.method,
      failureReason: payment.failureReason,
      periodEnd: payment.periodEnd,
      ...(redirectUrl ? { redirectUrl } : {}),
    };
  }

  private isSandbox() {
    return (process.env.FEEXPAY_API_URL || '').includes('sandbox');
  }

  // --- subscription lifecycle ------------------------------------------------

  override async syncSubscription(organizationId: string) {
    const subscription =
      await this._subscriptionService.getSubscriptionByOrganizationId(
        organizationId
      );
    return {
      active:
        !!subscription &&
        !subscription.deletedAt &&
        subscription.provider === FEEXPAY_PROVIDER,
    };
  }

  // Polled after a redirect with the payment id
  override async checkSubscription(organizationId: string, paymentId: string) {
    try {
      const view = await this.refresh(organizationId, paymentId);
      return view.status === 'SUCCESSFUL' ? 1 : 0;
    } catch (err) {
      return 0;
    }
  }

  // Nothing renews by itself: "cancelling" only means the period runs out.
  // The answer keeps the end date, so the page shows when access stops.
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
      // nothing changed: no "set to cancel" email
      unchanged: true,
    };
  }

  override async cancelAllSubscriptions() {
    return { cancelled: 0 };
  }

  // Super admin: end the plan now (no refund, FeexPay has no refund API)
  override async cancelSubscription(organizationId: string) {
    await this._subscriptionService.deleteSubscriptionByOrgId(
      organizationId,
      FEEXPAY_PROVIDER
    );
    return { cancelled: true };
  }

  override async getRenewalDate(organizationId: string) {
    const subscription =
      await this._subscriptionService.getSubscriptionByOrganizationId(
        organizationId
      );
    return {
      renewsAt:
        subscription?.provider === FEEXPAY_PROVIDER && subscription.cancelAt
          ? dayjs(subscription.cancelAt).unix()
          : null,
      trialing: false,
    };
  }

  override async getInvoices(organizationId: string): Promise<PaymentInvoice[]> {
    const payments = await this._payments.listSuccessful(
      organizationId,
      FEEXPAY_PROVIDER
    );
    return payments.map((payment) => ({
      id: payment.id,
      number: payment.reference,
      tier: payment.tier,
      period: payment.period,
      description: `${pricing[payment.tier]?.name || payment.tier} (${
        payment.period === 'YEARLY' ? 'annuel' : 'mensuel'
      })`,
      // XOF has no minor unit: the amount is in francs
      amount: payment.amount,
      currency: payment.currency,
      created: dayjs(payment.paidAt || payment.createdAt).unix(),
      periodEnd: payment.periodEnd ? dayjs(payment.periodEnd).unix() : 0,
      status: 'paid',
      downloadUrl: null,
      viewUrl: null,
    }));
  }

  override async getCharges(organizationId: string) {
    return this.getInvoices(organizationId);
  }

  // The price of the plan: no proration, a new plan starts when it is paid
  override async prorate(organizationId: string, body: BillingSubscribeDto) {
    return { price: planPrice(body.billing, body.period) };
  }

  override async getPackages() {
    return Object.fromEntries(
      (['month', 'year'] as const).map((recurring) => [
        recurring,
        Object.values(pricing)
          // TEAM is kept in pricing.ts as an alias of PRO
          .filter((plan) => plan.current !== 'FREE' && plan.current !== 'TEAM')
          .map((plan) => ({
            name: plan.name || plan.current,
            recurring,
            price: recurring === 'month' ? plan.month_price : plan.year_price,
          })),
      ])
    );
  }

  override async finishTrial(organization: Organization) {
    return { requiresAction: false, organizationId: organization.id };
  }
}
