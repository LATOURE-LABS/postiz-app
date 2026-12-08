import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Param,
  Post,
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
import {
  AdminClientsService,
  ClientStatus,
  clientStatuses,
} from '@gitroom/nestjs-libraries/database/prisma/admin-clients/admin-clients.service';
import {
  AdminExtendTrialDto,
  AdminSetPlanDto,
} from '@gitroom/nestjs-libraries/dtos/admin/admin-clients.dto';
import { PaymentService } from '@gitroom/nestjs-libraries/services/payment/payment.service';
import {
  AI_MODELS,
  AiUsageService,
} from '@gitroom/nestjs-libraries/database/prisma/ai-usage/ai-usage.service';
import { AiSettingsDto } from '@gitroom/nestjs-libraries/dtos/admin/ai-settings.dto';
import dayjs from 'dayjs';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';

@ApiTags('Admin')
@Controller('/admin')
export class AdminController {
  constructor(
    private _errorsService: ErrorsService,
    private _adminStatsService: AdminStatsService,
    private _providerAvailabilityService: ProviderAvailabilityService,
    private _adminClientsService: AdminClientsService,
    private _paymentService: PaymentService,
    private _aiUsageService: AiUsageService,
    private _mediaService: MediaService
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
    @Query('limit') limit?: string,
    @Query('status') status?: string
  ) {
    this.assertSuperAdmin(user);
    if (status && !clientStatuses.includes(status as ClientStatus)) {
      throw new HttpException(
        `status must be one of the following values: ${clientStatuses.join(
          ', '
        )}`,
        400
      );
    }
    return this._adminClientsService.list(
      search,
      page ? parseInt(page, 10) || 0 : 0,
      limit ? parseInt(limit, 10) || 20 : 20,
      (status as ClientStatus) || undefined
    );
  }

  @Get('/clients/:id')
  getClient(@GetUserFromRequest() user: User, @Param('id') id: string) {
    this.assertSuperAdmin(user);
    return this._adminClientsService.get(id);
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
    return this._adminClientsService.setPlan(
      id,
      user.id,
      body.tier,
      this._paymentService.getDefaultProviderName('web')
    );
  }

  // Removes the plan here only: a subscription paid through a payment
  // provider must also be cancelled there
  @Delete('/clients/:id/plan')
  removePlan(@GetUserFromRequest() user: User, @Param('id') id: string) {
    this.assertSuperAdmin(user);
    return this._adminClientsService.removePlan(id);
  }
  // The AI settings (model, credits) and this month's AI spend
  @Get('/ai')
  async aiSettings(@GetUserFromRequest() user: User) {
    this.assertSuperAdmin(user);
    return {
      settings: await this._aiUsageService.settings(),
      models: Object.entries(AI_MODELS).map(([id, model]) => ({
        id,
        ...model,
      })),
      report: await this._aiUsageService.monthlyReport(),
    };
  }

  @Put('/ai')
  updateAiSettings(
    @GetUserFromRequest() user: User,
    @Body() body: AiSettingsDto
  ) {
    this.assertSuperAdmin(user);
    return this._aiUsageService.updateSettings(body);
  }

  // Makes the previews of the files saved before they existed, one batch
  // (`limit`, 50 by default, 200 at most) from the `after` id. Call again
  // with the returned `next` until it is null; files that already have
  // their preview are never touched, so a run can be repeated
  @Post('/media/previews')
  createMissingPreviews(
    @GetUserFromRequest() user: User,
    @Query('limit') limit?: string,
    @Query('after') after?: string
  ) {
    this.assertSuperAdmin(user);
    return this._mediaService.createMissingPreviews(
      Math.min(Math.max(parseInt(limit || '', 10) || 50, 1), 200),
      after || undefined
    );
  }
}
