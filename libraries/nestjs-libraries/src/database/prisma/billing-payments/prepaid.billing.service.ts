import { Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { BillingPaymentsRepository } from '@gitroom/nestjs-libraries/database/prisma/billing-payments/billing-payments.repository';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { FeexpayProvider } from '@gitroom/nestjs-libraries/services/payment/providers/feexpay.provider';
import { FEEXPAY_PROVIDER } from '@gitroom/nestjs-libraries/services/payment/payment.providers';
import { feexpayConfigured } from '@gitroom/nestjs-libraries/services/payment/feexpay/feexpay.client';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import {
  dueReminder,
  GRACE_DAYS,
  graceEndsAt,
  REMINDER_DAYS,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/prepaid';

// The daily work of prepaid billing (prepaid.billing.workflow.ts): payments
// still pending are checked against FeexPay, renewal reminders are sent,
// and subscriptions past their grace period are removed. Every step is
// safe to run twice in a day.
@Injectable()
export class PrepaidBillingService {
  constructor(
    private _payments: BillingPaymentsRepository,
    private _subscriptionService: SubscriptionService,
    private _notificationService: NotificationService,
    private _feexpay: FeexpayProvider
  ) {}

  // A webhook FeexPay could not deliver: payments created in the last two
  // days and still pending after a few minutes are read from the API
  async reconcilePendingPayments() {
    if (!feexpayConfigured()) {
      return { checked: 0 };
    }
    const pending = await this._payments.listPending(
      dayjs().subtract(2, 'day').toDate(),
      dayjs().subtract(5, 'minute').toDate()
    );
    for (const payment of pending) {
      try {
        await this._feexpay.refreshPayment(payment);
      } catch (err) {
        console.error('prepaid_reconcile_failed', {
          payment_id: payment.id,
          error: (err as Error)?.message,
        });
      }
    }
    return { checked: pending.length };
  }

  async sendRenewalReminders() {
    const horizon = dayjs()
      .add(Math.max(...REMINDER_DAYS) + 1, 'day')
      .toDate();
    const ending = await this._payments.listPrepaidSubscriptionsEndingBefore(
      FEEXPAY_PROVIDER,
      horizon
    );

    let sent = 0;
    for (const subscription of ending) {
      try {
        const paidUntil = subscription.cancelAt!;
        // the reminders are stored on the payment that set this end date:
        // the subscription's identifier (not the payment ending last, an
        // older yearly payment can end after a newer monthly one)
        const payment = subscription.identifier
          ? await this._payments.getById(subscription.identifier)
          : null;
        if (
          !payment?.periodEnd ||
          payment.organizationId !== subscription.organizationId ||
          !dayjs(payment.periodEnd).isSame(paidUntil, 'second')
        ) {
          continue;
        }
        const due = dueReminder(paidUntil, payment.remindersSent);
        if (!due) {
          continue;
        }

        await this._payments.setRemindersSent(payment.id, [
          ...new Set([...payment.remindersSent, ...due.markAsSent]),
        ]);
        const { subject, html } = this.reminderEmail(
          subscription.subscriptionTier,
          paidUntil,
          due.daysLeft
        );
        await this._notificationService.sendEmailsToOrg(
          subscription.organizationId,
          subject,
          html,
          'info'
        );
        sent++;
      } catch (err) {
        console.error('prepaid_reminder_failed', {
          organization_id: subscription.organizationId,
          error: (err as Error)?.message,
        });
      }
    }
    return { sent };
  }

  // Past the end of the paid period plus GRACE_DAYS, back to FREE (nothing
  // is created or published anymore), like at the end of the trial
  async expireSubscriptions() {
    const expired = await this._payments.listPrepaidSubscriptionsEndingBefore(
      FEEXPAY_PROVIDER,
      dayjs().subtract(GRACE_DAYS, 'day').toDate()
    );
    for (const subscription of expired) {
      try {
        await this._subscriptionService.deleteSubscriptionByOrgId(
          subscription.organizationId,
          FEEXPAY_PROVIDER
        );
        console.log('prepaid_subscription_expired', {
          organization_id: subscription.organizationId,
          paid_until: subscription.cancelAt,
        });
      } catch (err) {
        console.error('prepaid_expire_failed', {
          organization_id: subscription.organizationId,
          error: (err as Error)?.message,
        });
      }
    }
    return { expired: expired.length };
  }

  private reminderEmail(tier: string, paidUntil: Date, daysLeft: number) {
    const plan = pricing[tier]?.name || tier;
    const date = dayjs(paidUntil).format('DD/MM/YYYY');
    const suspended = dayjs(graceEndsAt(paidUntil)).format('DD/MM/YYYY');
    const link = `${process.env.FRONTEND_URL}/billing`;
    const subject =
      daysLeft <= 0
        ? `Votre abonnement Tamtam ${plan} se termine aujourd'hui`
        : `Votre abonnement Tamtam ${plan} se termine dans ${daysLeft} jour${
            daysLeft > 1 ? 's' : ''
          }`;
    const html = [
      `Bonjour,`,
      `Votre abonnement Tamtam <strong>${plan}</strong> est payé jusqu'au <strong>${date}</strong>.`,
      `Pour continuer à publier sans interruption, renouvelez-le en Mobile Money ou par carte :`,
      `<a href="${link}">Renouveler mon abonnement</a>`,
      `Sans renouvellement, votre compte passera en lecture seule le ${suspended} : vos publications programmées ne seront plus envoyées.`,
    ].join('<br /><br />');
    return { subject, html };
  }
}
