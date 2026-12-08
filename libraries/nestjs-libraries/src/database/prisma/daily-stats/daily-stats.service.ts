import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { DailyStatsRepository } from '@gitroom/nestjs-libraries/database/prisma/daily-stats/daily-stats.repository';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import {
  BrandActor,
  CustomerAccessService,
} from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.service';
import {
  AnalyticsData,
  SocialProvider,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { RefreshToken } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { Integration } from '@prisma/client';
import { timer } from '@gitroom/helpers/utils/timer';

dayjs.extend(utc);

// The channels one activity of the night goes through
const CHANNELS_PER_PAGE = 20;
// The pause between two channels the night calls, for the rate limits
const PAUSE_BETWEEN_CHANNELS = 1000;
// The days a provider gives when it doesn't say which ranges it supports
const DEFAULT_WINDOW = 7;
// The most days GET /analytics/:integration/daily answers at once
export const DAILY_STATS_MAX_DAYS = 400;

export interface DailyStats {
  days: { date: string; values: Record<string, number> }[];
  firstDate: string | null;
  lastDate: string | null;
}

// The metrics of each channel saved day by day (UTC), so a past period can
// still be read once the platform no longer gives it. Only the metrics with
// a stable key are saved; a day already saved is never written again
@Injectable()
export class DailyStatsService {
  constructor(
    private _dailyStatsRepository: DailyStatsRepository,
    private _integrationService: IntegrationService,
    private _integrationManager: IntegrationManager,
    private _refreshIntegrationService: RefreshIntegrationService,
    private _customerAccessService: CustomerAccessService
  ) {}

  // The ranges (in days) a provider's analytics() supports, empty when the
  // channel has no statistics
  private ranges(provider?: SocialProvider) {
    if (!provider?.analytics) {
      return [];
    }
    return provider.analyticsDays
      ? provider.analyticsDays().filter((days) => days > 0)
      : [DEFAULT_WINDOW];
  }

  // The days of the window the provider still gives (`window` days up to
  // yesterday, today is not over) that are not saved yet, oldest first
  missingDays(today: string, window: number, stored: string[]) {
    const saved = new Set(stored);
    const end = dayjs.utc(today);
    const days: string[] = [];
    for (let back = window; back >= 1; back--) {
      const day = end.subtract(back, 'day').format('YYYY-MM-DD');
      if (!saved.has(day)) {
        days.push(day);
      }
    }
    return days;
  }

  // The shortest range the provider supports that reaches the oldest
  // missing day, the longest one when none does
  rangeToLoad(ranges: number[], today: string, missing: string[]) {
    const sorted = [...ranges].sort((a, b) => a - b);
    const reach = dayjs.utc(today).diff(dayjs.utc(missing[0]), 'day');
    return sorted.find((days) => days >= reach) || sorted[sorted.length - 1];
  }

  // The values of the keyed daily metrics on the missing days; a metric
  // that is not one point a day is left out, the first of a key wins
  dailyValues(analytics: AnalyticsData[], missing: string[]) {
    const wanted = new Set(missing);
    const values = new Map<string, { date: string; key: string; value: number }>();
    for (const metric of analytics || []) {
      if (!metric?.key || metric.notDaily) {
        continue;
      }
      for (const point of metric.data || []) {
        const day = dayjs.utc(point?.date);
        const value = Number(point?.total);
        if (!day.isValid() || !Number.isFinite(value)) {
          continue;
        }
        const date = day.format('YYYY-MM-DD');
        const id = `${date}:${metric.key}`;
        if (!wanted.has(date) || values.has(id)) {
          continue;
        }
        values.set(id, { date, key: metric.key, value });
      }
    }
    return [...values.values()];
  }

  // The provider's analytics for `days` days, the token refreshed first
  // when it expired and once more when the provider asks for it
  private async loadAnalytics(
    integration: Integration,
    provider: SocialProvider,
    days: number,
    forceRefresh = false
  ): Promise<AnalyticsData[]> {
    let token = integration.token;
    if (
      forceRefresh ||
      (dayjs(integration.tokenExpiration).isBefore(dayjs()) &&
        !provider.noRefreshBeforeCall)
    ) {
      const refreshed = await this._refreshIntegrationService.refresh(
        integration
      );
      if (!refreshed || !refreshed.accessToken) {
        return [];
      }
      token = refreshed.accessToken;
      if (provider.refreshWait) {
        await timer(10000);
      }
    }

    try {
      return await provider.analytics!(integration.internalId, token, days);
    } catch (err) {
      if (err instanceof RefreshToken && !forceRefresh) {
        return this.loadAnalytics(integration, provider, days, true);
      }
      throw err;
    }
  }

  // Saves the missing days of one channel; false when it was not called
  private async saveChannel(id: string, organizationId: string, today: string) {
    const integration = await this._integrationService.getIntegrationById(
      organizationId,
      id
    );
    if (
      !integration ||
      integration.deletedAt ||
      integration.disabled ||
      integration.refreshNeeded ||
      integration.inBetweenSteps
    ) {
      return false;
    }

    const provider = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );
    const ranges = this.ranges(provider);
    if (!ranges.length) {
      return false;
    }

    const window = Math.max(...ranges);
    const from = dayjs.utc(today).subtract(window, 'day').format('YYYY-MM-DD');
    const missing = this.missingDays(
      today,
      window,
      await this._dailyStatsRepository.storedDays(id, from)
    );
    if (!missing.length) {
      return false;
    }

    const analytics = await this.loadAnalytics(
      integration,
      provider,
      this.rangeToLoad(ranges, today, missing)
    );
    const rows = this.dailyValues(analytics, missing);
    if (rows.length) {
      await this._dailyStatsRepository.saveDays(
        rows.map((row) => ({ ...row, organizationId, integrationId: id }))
      );
    }
    return true;
  }

  // One page of the nightly save, from the channel after `cursor`. A channel
  // that fails is logged and skipped, it never stops the others. Returns the
  // cursor of the next page, null after the last one
  async saveDailyStatsPage(cursor?: string) {
    const today = dayjs.utc().format('YYYY-MM-DD');
    const channels = await this._dailyStatsRepository.channelsPage(
      CHANNELS_PER_PAGE,
      cursor
    );

    for (const channel of channels) {
      try {
        if (
          (await this.saveChannel(channel.id, channel.organizationId, today)) &&
          channel !== channels[channels.length - 1]
        ) {
          await timer(PAUSE_BETWEEN_CHANNELS);
        }
      } catch (err) {
        console.error(
          `Could not save the daily statistics of integration ${channel.id}:`,
          (err as Error)?.message || err
        );
      }
    }

    return channels.length === CHANNELS_PER_PAGE
      ? channels[channels.length - 1].id
      : null;
  }

  // The saved days of a channel between `from` and `to` (YYYY-MM-DD, both
  // included, DAILY_STATS_MAX_DAYS at most), oldest first
  async daily(
    actor: BrandActor,
    integrationId: string,
    from: string,
    to: string
  ): Promise<DailyStats> {
    await this._customerAccessService.checkChannels(
      actor,
      [integrationId],
      'read'
    );

    // a day that doesn't exist (2026-02-30) would roll over to another one
    const start = dayjs.utc(from);
    const end = dayjs.utc(to);
    if (
      start.format('YYYY-MM-DD') !== from ||
      end.format('YYYY-MM-DD') !== to ||
      end.isBefore(start)
    ) {
      throw new BadRequestException(
        'from and to must be days (YYYY-MM-DD), from before to'
      );
    }
    if (end.diff(start, 'day') + 1 > DAILY_STATS_MAX_DAYS) {
      throw new BadRequestException(
        `At most ${DAILY_STATS_MAX_DAYS} days at once`
      );
    }

    if (
      !(await this._dailyStatsRepository.getChannel(
        actor.org.id,
        integrationId
      ))
    ) {
      throw new NotFoundException('Integration not found');
    }

    const rows = await this._dailyStatsRepository.getDays(
      integrationId,
      from,
      to
    );
    const days: DailyStats['days'] = [];
    for (const row of rows) {
      const last = days[days.length - 1];
      if (last?.date === row.date) {
        last.values[row.key] = row.value;
      } else {
        days.push({ date: row.date, values: { [row.key]: row.value } });
      }
    }

    return {
      days,
      ...(await this._dailyStatsRepository.bounds(integrationId)),
    };
  }
}
