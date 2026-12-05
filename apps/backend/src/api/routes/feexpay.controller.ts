import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { PaymentService } from '@gitroom/nestjs-libraries/services/payment/payment.service';
import { FeexpayProvider } from '@gitroom/nestjs-libraries/services/payment/providers/feexpay.provider';
import { FEEXPAY_PROVIDER } from '@gitroom/nestjs-libraries/services/payment/payment.providers';
import { FEEXPAY_CHANNELS } from '@gitroom/nestjs-libraries/services/payment/feexpay/feexpay.channels';
import { FeexpayPayDto } from '@gitroom/nestjs-libraries/dtos/billing/feexpay.pay.dto';

// The payment page of a FeexPay checkout (/billing/pay/:id). The checkout is
// created by POST /billing/subscribe; the webhook is POST /payment/feexpay.
@ApiTags('Billing')
@Controller('/billing/feexpay')
export class FeexpayController {
  constructor(
    private _feexpay: FeexpayProvider,
    private _paymentService: PaymentService
  ) {}

  @Get('/channels')
  channels() {
    return FEEXPAY_CHANNELS;
  }

  @Get('/payments/:id')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  async payment(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    return this._feexpay.refresh(org.id, id);
  }

  @Post('/payments/:id/pay')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  async pay(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: FeexpayPayDto
  ) {
    await this._paymentService.assertCanUseProvider(org.id, FEEXPAY_PROVIDER);
    return this._feexpay.pay(org.id, user.id, id, body);
  }
}
