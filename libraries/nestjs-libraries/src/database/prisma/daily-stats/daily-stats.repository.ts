import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';

@Injectable()
export class DailyStatsRepository {
  constructor(
    private _dailyStat: PrismaRepository<'integrationDailyStat'>,
    private _integration: PrismaRepository<'integration'>
  ) {}

  // One page of the channels the night saves: social, not deleted, not
  // disabled and not waiting for a reconnection, in id order from `afterId`
  channelsPage(take: number, afterId?: string) {
    return this._integration.model.integration.findMany({
      where: {
        ...(afterId ? { id: { gt: afterId } } : {}),
        type: 'social',
        deletedAt: null,
        disabled: false,
        refreshNeeded: false,
        inBetweenSteps: false,
      },
      orderBy: {
        id: 'asc',
      },
      take,
      select: {
        id: true,
        organizationId: true,
        providerIdentifier: true,
      },
    });
  }

  getChannel(org: string, id: string) {
    return this._integration.model.integration.findFirst({
      where: {
        id,
        organizationId: org,
      },
      select: {
        id: true,
      },
    });
  }

  // the days of the channel already saved from `from` on
  async storedDays(integrationId: string, from: string) {
    return (
      await this._dailyStat.model.integrationDailyStat.findMany({
        where: {
          integrationId,
          date: { gte: from },
        },
        distinct: ['date'],
        select: {
          date: true,
        },
      })
    ).map((row) => row.date);
  }

  // a day already saved is never written again
  saveDays(
    rows: {
      organizationId: string;
      integrationId: string;
      date: string;
      key: string;
      value: number;
    }[]
  ) {
    return this._dailyStat.model.integrationDailyStat.createMany({
      data: rows,
      skipDuplicates: true,
    });
  }

  getDays(integrationId: string, from: string, to: string) {
    return this._dailyStat.model.integrationDailyStat.findMany({
      where: {
        integrationId,
        date: { gte: from, lte: to },
      },
      orderBy: [{ date: 'asc' }, { key: 'asc' }],
      select: {
        date: true,
        key: true,
        value: true,
      },
    });
  }

  // the first and the last day saved for the channel
  async bounds(integrationId: string) {
    const { _min, _max } =
      await this._dailyStat.model.integrationDailyStat.aggregate({
        where: { integrationId },
        _min: { date: true },
        _max: { date: true },
      });
    return { firstDate: _min.date || null, lastDate: _max.date || null };
  }
}
