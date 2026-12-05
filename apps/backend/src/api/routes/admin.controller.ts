import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { User } from '@prisma/client';
import { ApiTags } from '@nestjs/swagger';
import { ErrorsService } from '@gitroom/nestjs-libraries/database/prisma/errors/errors.service';
import { AdminStatsService } from '@gitroom/nestjs-libraries/database/prisma/admin-stats/admin-stats.service';
import { ProviderAvailabilityService } from '@gitroom/nestjs-libraries/database/prisma/provider-availability/provider-availability.service';
import { ProviderAvailabilityDto } from '@gitroom/nestjs-libraries/dtos/admin/provider-availability.dto';
import { AdminClientsService } from '@gitroom/nestjs-libraries/database/prisma/admin-clients/admin-clients.service';
import {
  AdminExtendTrialDto,
  AdminSetPlanDto,
} from '@gitroom/nestjs-libraries/dtos/admin/admin-clients.dto';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { PaymentService } from '@gitroom/nestjs-libraries/services/payment/payment.service';
import dayjs from 'dayjs';

@ApiTags('Admin')
@Controller('/admin')
export class AdminController {
  constructor(
    private _errorsService: ErrorsService,
    private _adminStatsService: AdminStatsService,
    private _providerAvailabilityService: ProviderAvailabilityService,
    private _adminClientsService: AdminClientsService,
    private _subscriptionService: SubscriptionService,
    private _paymentService: PaymentService
  ) {}

  private assertSuperAdmin(user: User) {
    if (!user?.isSuperAdmin) {
      throw new HttpException('Unauthorized', 400);
    }
  }

  @Get('/errors')
  async listErrors(
    @GetUserFromRequest() user: User,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('platform') platform?: string,
    @Query('email') email?: string,
    @Query('unknownFirst') unknownFirst?: string
  ) {
    this.assertSuperAdmin(user);
    return this._errorsService.listErrors({
      page: page ? parseInt(page, 10) : 0,
      limit: limit ? parseInt(limit, 10) : 20,
      platform: platform || undefined,
      email: email || undefined,
      unknownFirst: unknownFirst === 'true' || unknownFirst === '1',
    });
  }

  @Get('/errors/platforms')
  async listPlatforms(@GetUserFromRequest() user: User) {
    this.assertSuperAdmin(user);
    return this._errorsService.listPlatforms();
  }

  @Get('/stats')
  async getStats(
    @GetUserFromRequest() user: User,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('unknownOnly') unknownOnly?: string
  ) {
    this.assertSuperAdmin(user);

    const fromDate = from ? dayjs(from) : dayjs().subtract(30, 'day');
    const toDate = to ? dayjs(to) : dayjs();

    return this._adminStatsService.getStats({
      from: fromDate.startOf('day').toDate(),
      to: toDate.endOf('day').toDate(),
      unknownOnly: unknownOnly === 'true' || unknownOnly === '1',
    });
  }

  @Get('/networks')
  listNetworks(@GetUserFromRequest() user: User) {
    this.assertSuperAdmin(user);
    return this._providerAvailabilityService.list();
  }

  @Put('/networks/:identifier')
  setNetwork(
    @GetUserFromRequest() user: User,
    @Param('identifier') identifier: string,
    @Body() body: ProviderAvailabilityDto
  ) {
    this.assertSuperAdmin(user);
    return this._providerAvailabilityService.setEnabled(
      identifier,
      body.enabled
    );
  }
  @Get('/clients')
  listClients(
    @GetUserFromRequest() user: User,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string
  ) {
    this.assertSuperAdmin(user);
    return this._adminClientsService.list(
      search,
      page ? parseInt(page, 10) || 0 : 0,
      limit ? parseInt(limit, 10) || 20 : 20
    );
  }

  @Get('/clients-stats')
  clientsStats(@GetUserFromRequest() user: User) {
    this.assertSuperAdmin(user);
    return this._adminClientsService.stats();
  }

  @Put('/clients/:id/trial')
  extendTrial(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AdminExtendTrialDto
  ) {
    this.assertSuperAdmin(user);
    return this._adminClientsService.extendTrial(id, body.days);
  }

  // A plan given by hand (paid outside of the app), the same way the
  // impersonation bar adds one
  @Put('/clients/:id/plan')
  async setPlan(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AdminSetPlanDto
  ) {
    this.assertSuperAdmin(user);
    await this._subscriptionService.addSubscription(
      id,
      user.id,
      body.tier,
      this._paymentService.getDefaultProviderName('web')
    );
    return { success: true };
  }

  @Delete('/clients/:id/plan')
  async removePlan(@GetUserFromRequest() user: User, @Param('id') id: string) {
    this.assertSuperAdmin(user);
    const subscription = await this._subscriptionService.getSubscription(id);
    if (!subscription) {
      return { success: true };
    }
    if (subscription.isLifetime) {
      throw new HttpException('A lifetime plan cannot be removed here', 400);
    }
    await this._subscriptionService.deleteSubscriptionByOrgId(
      id,
      subscription.provider
    );
    return { success: true };
  }
}
