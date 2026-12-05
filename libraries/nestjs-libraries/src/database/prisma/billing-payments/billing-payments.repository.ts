import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

type Tier = 'STANDARD' | 'PRO' | 'TEAM' | 'ULTIMATE';
type Period = 'MONTHLY' | 'YEARLY';

@Injectable()
export class BillingPaymentsRepository {
  constructor(
    private _payment: PrismaRepository<'billingPayment'>,
    private _subscription: PrismaRepository<'subscription'>
  ) {}

  create(data: {
    organizationId: string;
    userId?: string;
    provider: string;
    tier: Tier;
    period: Period;
    amount: number;
    currency: string;
  }) {
    return this._payment.model.billingPayment.create({ data });
  }

  getForOrganization(organizationId: string, id: string) {
    return this._payment.model.billingPayment.findFirst({
      where: { id, organizationId },
    });
  }

  getById(id: string) {
    return this._payment.model.billingPayment.findUnique({ where: { id } });
  }

  getByReference(reference: string) {
    return this._payment.model.billingPayment.findUnique({
      where: { reference },
    });
  }

  // A payment request was sent to the provider. A new attempt on the same
  // payment (after a failure) gets a new idempotency key.
  markPending(
    id: string,
    data: {
      method: string;
      phoneNumber?: string | null;
      reference: string;
      checkoutUrl?: string | null;
    }
  ) {
    return this._payment.model.billingPayment.update({
      where: { id },
      data: { ...data, status: 'PENDING', failureReason: null },
    });
  }

  renewIdempotencyKey(id: string, idempotencyKey: string) {
    return this._payment.model.billingPayment.update({
      where: { id },
      data: { idempotencyKey },
    });
  }

  // Never turns a successful payment back into a failed one
  async markFailed(id: string, reason: string | null) {
    const { count } = await this._payment.model.billingPayment.updateMany({
      where: { id, status: { not: 'SUCCESSFUL' } },
      data: { status: 'FAILED', failureReason: reason?.slice(0, 500) || null },
    });
    return count > 0;
  }

  // true only for the call that moved the payment to SUCCESSFUL, so a
  // webhook and a status poll arriving together extend the period once
  async markSuccessful(
    id: string,
    data: { periodStart: Date; periodEnd: Date; paidAt: Date }
  ) {
    const { count } = await this._payment.model.billingPayment.updateMany({
      where: { id, status: { not: 'SUCCESSFUL' } },
      data: { ...data, status: 'SUCCESSFUL', failureReason: null },
    });
    return count > 0;
  }

  // Payments still waiting for the customer, for the daily reconciliation
  listPending(createdAfter: Date, createdBefore: Date) {
    return this._payment.model.billingPayment.findMany({
      where: {
        status: 'PENDING',
        reference: { not: null },
        createdAt: { gte: createdAfter, lte: createdBefore },
      },
      take: 500,
    });
  }

  listSuccessful(organizationId: string, provider: string) {
    return this._payment.model.billingPayment.findMany({
      where: { organizationId, provider, status: 'SUCCESSFUL' },
      orderBy: { paidAt: 'desc' },
      take: 100,
    });
  }

  // The payment that set the current end of the paid period
  latestSuccessful(organizationId: string, provider: string) {
    return this._payment.model.billingPayment.findFirst({
      where: { organizationId, provider, status: 'SUCCESSFUL' },
      orderBy: { periodEnd: 'desc' },
    });
  }

  setRemindersSent(id: string, remindersSent: string[]) {
    return this._payment.model.billingPayment.update({
      where: { id },
      data: { remindersSent },
    });
  }

  // Subscriptions of a prepaid provider that end before `before`
  // (cancelAt is the end of the paid period; a plan given by a super admin
  // has none and never ends)
  listPrepaidSubscriptionsEndingBefore(provider: string, before: Date) {
    return this._subscription.model.subscription.findMany({
      where: {
        provider,
        deletedAt: null,
        isLifetime: false,
        cancelAt: { not: null, lte: before },
      },
      select: {
        organizationId: true,
        subscriptionTier: true,
        period: true,
        cancelAt: true,
      },
      take: 1000,
    });
  }
}
