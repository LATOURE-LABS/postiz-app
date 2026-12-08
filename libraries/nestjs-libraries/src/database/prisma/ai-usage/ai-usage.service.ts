import { HttpException, Injectable, Logger } from '@nestjs/common';
import { AiSettings } from '@prisma/client';
import dayjs from 'dayjs';
import { AiUsageRepository } from '@gitroom/nestjs-libraries/database/prisma/ai-usage/ai-usage.repository';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import {
  arePlansEnforced,
  isInTrial,
  trialStartedAt,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/trial';
import { AiSettingsDto } from '@gitroom/nestjs-libraries/dtos/admin/ai-settings.dto';

// The Claude models a super admin can pick, with their list prices in USD per
// million tokens (platform.claude.com/docs/en/about-claude/pricing)
export const AI_MODELS: Record<
  string,
  {
    name: string;
    input: number;
    cacheWrite: number;
    cacheRead: number;
    output: number;
    // a prompt over this many tokens costs `longPromptFactor` times more
    longPromptOver?: number;
    longPromptFactor?: number;
  }
> = {
  'claude-sonnet-5-5': {
    name: 'Claude Sonnet 5.5',
    input: 2,
    cacheWrite: 2.5,
    cacheRead: 0.1,
    output: 10,
  },
  'claude-opus-5-5': {
    name: 'Claude Opus 5.5',
    input: 4,
    cacheWrite: 5,
    cacheRead: 0.2,
    output: 20,
  },
  'claude-haiku-5-5': {
    name: 'Claude Haiku 5.5',
    input: 0.1,
    cacheWrite: 0.125,
    cacheRead: 0.01,
    output: 0.5,
    longPromptOver: 100000,
    longPromptFactor: 5,
  },
};

// the web search tool of the Claude API, per search
const WEB_SEARCH_USD = 0.01;

export interface AiTokenUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearches: number;
}

export interface AiCredits {
  used: number;
  // null: no limit (plans are not enforced on this instance)
  quota: number | null;
  left: number | null;
  periodStart: Date;
}

@Injectable()
export class AiUsageService {
  private _settings?: { at: number; value: AiSettings };

  constructor(
    private _aiUsageRepository: AiUsageRepository,
    private _subscriptionService: SubscriptionService,
    private _organizationService: OrganizationService
  ) {}

  // read on every AI call, kept a little to spare the database
  async settings() {
    if (this._settings && Date.now() - this._settings.at < 30000) {
      return this._settings.value;
    }
    const value = await this._aiUsageRepository.getSettings();
    this._settings = { at: Date.now(), value };
    return value;
  }

  async updateSettings(body: AiSettingsDto) {
    if (!AI_MODELS[body.model]) {
      throw new HttpException('Unknown model', 400);
    }
    const value = await this._aiUsageRepository.updateSettings(body);
    this._settings = { at: Date.now(), value };
    return value;
  }

  // a dated or suffixed id (claude-sonnet-5-5-...) is priced as its model
  private priceOf(model: string) {
    const id = Object.keys(AI_MODELS)
      .sort((a, b) => b.length - a.length)
      .find((key) => model === key || model?.startsWith(key + '-'));
    if (!id) {
      Logger.warn(`No price for the AI model ${model}`, 'AiUsageService');
    }
    return AI_MODELS[id || 'claude-sonnet-5-5'];
  }

  costOfTokens(usage: AiTokenUsage) {
    const price = this.priceOf(usage.model);
    const prompt =
      usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
    const factor =
      price.longPromptOver && prompt > price.longPromptOver
        ? price.longPromptFactor || 1
        : 1;
    return (
      (factor *
        (usage.inputTokens * price.input +
          usage.cacheWriteTokens * price.cacheWrite +
          usage.cacheReadTokens * price.cacheRead +
          usage.outputTokens * price.output)) /
        1e6 +
      usage.webSearches * WEB_SEARCH_USD
    );
  }

  // Never throws: a failed record must not fail the AI answer it measured
  async recordTokens(
    organizationId: string,
    feature: string,
    usage: AiTokenUsage
  ) {
    try {
      await this._aiUsageRepository.record({
        organizationId,
        feature,
        provider: 'anthropic',
        ...usage,
        costUsd: this.costOfTokens(usage),
      });
    } catch (err) {
      Logger.error(`Could not record AI usage: ${err}`, 'AiUsageService');
    }
  }

  async recordImages(
    organizationId: string,
    feature: string,
    model: string,
    images: number
  ) {
    try {
      const { imageCostUsd } = await this.settings();
      await this._aiUsageRepository.record({
        organizationId,
        feature,
        provider: 'openai',
        model,
        images,
        costUsd: images * imageCostUsd,
      });
    } catch (err) {
      Logger.error(`Could not record AI usage: ${err}`, 'AiUsageService');
    }
  }

  private quotaOf(settings: AiSettings, tier: string) {
    switch (tier) {
      case 'STANDARD':
        return settings.creditsStandard;
      case 'PRO':
      case 'TEAM':
        return settings.creditsPro;
      case 'ULTIMATE':
        return settings.creditsUltimate;
      default:
        return 0;
    }
  }

  // Credits are counted from the real cost of the period: the month for a
  // subscription, the whole trial for a trial
  async credits(organizationId: string): Promise<AiCredits> {
    const settings = await this.settings();
    const monthStart = dayjs().startOf('month').toDate();
    const toCredits = (cost: number) =>
      Math.ceil(cost / settings.usdPerCredit - 1e-9);

    if (!arePlansEnforced()) {
      return {
        used: toCredits(
          await this._aiUsageRepository.costSince(organizationId, monthStart)
        ),
        quota: null,
        left: null,
        periodStart: monthStart,
      };
    }

    const subscription = await this._subscriptionService.getSubscription(
      organizationId
    );
    const org = subscription
      ? null
      : await this._organizationService.getOrgById(organizationId);
    const trial = !subscription && isInTrial(org);

    // a trial counts from its start; a plan from the start of the month, or
    // from its activation when that is later (the trial's usage is not taken
    // from the plan)
    const latest = (...dates: Date[]) =>
      new Date(Math.max(...dates.map((d) => d.getTime())));
    const periodStart = trial
      ? trialStartedAt(org!)
      : subscription
      ? latest(monthStart, subscription.createdAt)
      : monthStart;
    const quota = subscription
      ? this.quotaOf(settings, subscription.subscriptionTier)
      : trial
      ? settings.creditsTrial
      : 0;
    const used = toCredits(
      await this._aiUsageRepository.costSince(organizationId, periodStart)
    );

    return { used, quota, left: Math.max(quota - used, 0), periodStart };
  }

  async hasCredits(organizationId: string) {
    const { left } = await this.credits(organizationId);
    return left === null || left > 0;
  }

  // the AI spend of organizations this month, for the back office
  async monthlyCostOf(organizationIds: string[]) {
    const rows = await this._aiUsageRepository.costPerOrganizationSince(
      organizationIds,
      dayjs().startOf('month').toDate()
    );
    return new Map(rows.map((r) => [r.organizationId, r._sum.costUsd || 0]));
  }

  // the AI requests of one organization this month and their real cost
  async monthlyUsageOf(organizationId: string) {
    const usage = await this._aiUsageRepository.usageSince(
      organizationId,
      dayjs().startOf('month').toDate()
    );
    return {
      requests: usage._count._all,
      costUsd: usage._sum.costUsd || 0,
    };
  }

  async monthlyReport() {
    const from = dayjs().startOf('month').toDate();
    const [totals, top] = await Promise.all([
      this._aiUsageRepository.totalsSince(from),
      this._aiUsageRepository.topOrganizationsSince(from, 10),
    ]);
    return {
      from,
      totals: totals.map((t) => ({
        provider: t.provider,
        model: t.model,
        requests: t._count._all,
        costUsd: t._sum.costUsd || 0,
        inputTokens: t._sum.inputTokens || 0,
        outputTokens: t._sum.outputTokens || 0,
        images: t._sum.images || 0,
        webSearches: t._sum.webSearches || 0,
      })),
      top: top.map((t) => ({
        organizationId: t.organizationId,
        requests: t._count._all,
        costUsd: t._sum.costUsd || 0,
      })),
    };
  }
}
