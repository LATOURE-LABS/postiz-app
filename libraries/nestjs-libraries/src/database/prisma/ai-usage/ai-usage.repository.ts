import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

const SETTINGS_ID = 'default';

@Injectable()
export class AiUsageRepository {
  constructor(
    private _aiSettings: PrismaRepository<'aiSettings'>,
    private _aiUsage: PrismaRepository<'aiUsage'>
  ) {}

  // the defaults of the schema until a super admin saves them once
  getSettings() {
    return this._aiSettings.model.aiSettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID },
      update: {},
    });
  }

  updateSettings(data: Prisma.AiSettingsUpdateInput) {
    return this._aiSettings.model.aiSettings.upsert({
      where: { id: SETTINGS_ID },
      create: { ...(data as Prisma.AiSettingsCreateInput), id: SETTINGS_ID },
      update: data,
    });
  }

  record(data: Prisma.AiUsageUncheckedCreateInput) {
    return this._aiUsage.model.aiUsage.create({
      data,
      select: { id: true },
    });
  }

  async costSince(organizationId: string, from: Date) {
    const sum = await this._aiUsage.model.aiUsage.aggregate({
      where: { organizationId, createdAt: { gte: from } },
      _sum: { costUsd: true },
    });
    return sum._sum.costUsd || 0;
  }

  usageSince(organizationId: string, from: Date) {
    return this._aiUsage.model.aiUsage.aggregate({
      where: { organizationId, createdAt: { gte: from } },
      _sum: { costUsd: true },
      _count: { _all: true },
    });
  }

  costPerOrganizationSince(organizationIds: string[], from: Date) {
    return this._aiUsage.model.aiUsage.groupBy({
      by: ['organizationId'],
      where: { organizationId: { in: organizationIds }, createdAt: { gte: from } },
      _sum: { costUsd: true },
    });
  }

  totalsSince(from: Date) {
    return this._aiUsage.model.aiUsage.groupBy({
      by: ['provider', 'model'],
      where: { createdAt: { gte: from } },
      _sum: {
        costUsd: true,
        inputTokens: true,
        outputTokens: true,
        images: true,
        webSearches: true,
      },
      _count: { _all: true },
    });
  }

  topOrganizationsSince(from: Date, take: number) {
    return this._aiUsage.model.aiUsage.groupBy({
      by: ['organizationId'],
      where: { createdAt: { gte: from } },
      _sum: { costUsd: true },
      _count: { _all: true },
      orderBy: { _sum: { costUsd: 'desc' } },
      take,
    });
  }
}
