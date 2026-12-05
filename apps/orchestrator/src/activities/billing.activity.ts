import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { PrepaidBillingService } from '@gitroom/nestjs-libraries/database/prisma/billing-payments/prepaid.billing.service';

@Injectable()
@Activity()
export class BillingActivity {
  constructor(private _prepaidBillingService: PrepaidBillingService) {}

  @ActivityMethod()
  async reconcilePendingPayments() {
    return this._prepaidBillingService.reconcilePendingPayments();
  }

  @ActivityMethod()
  async sendRenewalReminders() {
    return this._prepaidBillingService.sendRenewalReminders();
  }

  @ActivityMethod()
  async expirePrepaidSubscriptions() {
    return this._prepaidBillingService.expireSubscriptions();
  }
}
