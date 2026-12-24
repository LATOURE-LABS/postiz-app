import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { Integration } from '@prisma/client';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { DailyStatsService } from '@gitroom/nestjs-libraries/database/prisma/daily-stats/daily-stats.service';

@Injectable()
@Activity()
export class IntegrationsActivity {
  constructor(
    private _integrationService: IntegrationService,
    private _refreshIntegrationService: RefreshIntegrationService,
    private _dailyStatsService: DailyStatsService,
    private _subscriptionService: SubscriptionService
  ) {}

  @ActivityMethod()
  async getIntegrationsById(id: string, orgId: string) {
    return this._integrationService.getIntegrationById(orgId, id);
  }

  async refreshToken(integration: Integration) {
    return this._refreshIntegrationService.refresh(
      await this._integrationService.decryptTokens(integration)
    );
  }

  @ActivityMethod()
  async checkTokens() {
    return this._integrationService.checkTokens();
  }

  @ActivityMethod()
  async expirePlans() {
    return this._subscriptionService.expirePlans();
  }

  @ActivityMethod()
  async encryptStoredTokens(afterId?: string) {
    return this._integrationService.encryptStoredTokens(afterId);
  }

  // One page of the nightly statistics, the cursor of the next one or null
  @ActivityMethod()
  async saveDailyStats({ cursor }: { cursor?: string }) {
    return this._dailyStatsService.saveDailyStatsPage(cursor);
  }
}
