import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';

@Injectable()
export class NotificationsRepository {
  constructor(
    private _notifications: PrismaRepository<'notifications'>,
    private _user: PrismaRepository<'user'>
  ) {}

  getLastReadNotification(userId: string) {
    return this._user.model.user.findFirst({
      where: {
        id: userId,
      },
      select: {
        lastReadNotifications: true,
      },
    });
  }

  async getMainPageCount(organizationId: string, userId: string) {
    const { lastReadNotifications } = (await this.getLastReadNotification(
      userId
    ))!;

    return {
      total: await this._notifications.model.notifications.count({
        where: {
          organizationId,
          createdAt: {
            gt: lastReadNotifications!,
          },
        },
      }),
    };
  }

  // the unread ones, with what they are about, to count those a member sees
  async getUnread(organizationId: string, userId: string) {
    const { lastReadNotifications } = (await this.getLastReadNotification(
      userId
    ))!;

    return this._notifications.model.notifications.findMany({
      where: {
        organizationId,
        createdAt: {
          gt: lastReadNotifications!,
        },
      },
      select: {
        params: true,
      },
    });
  }

  // `integrationId`: the channel it is about, kept with its values so a
  // member only sees the notifications of the customers they can see
  async createNotification(
    organizationId: string,
    content: string,
    details?: { type: string; params?: Record<string, any> },
    integrationId?: string
  ) {
    const params = {
      ...(details?.params || {}),
      ...(integrationId ? { integrationId } : {}),
    };
    await this._notifications.model.notifications.create({
      data: {
        organizationId,
        content,
        ...(details ? { type: details.type } : {}),
        ...(Object.keys(params).length ? { params } : {}),
      },
    });
  }

  async getNotificationsSince(organizationId: string, since: string) {
    return this._notifications.model.notifications.findMany({
      where: {
        organizationId,
        createdAt: {
          gte: new Date(since),
        },
      },
    });
  }

  async getNotificationsPaginated(organizationId: string, page: number) {
    const limit = 100;
    const skip = page * limit;

    const where = {
      organizationId,
      deletedAt: null as Date | null,
    };

    const [notifications, total] = await Promise.all([
      this._notifications.model.notifications.findMany({
        where,
        orderBy: {
          createdAt: 'desc',
        },
        skip,
        take: limit,
        select: {
          id: true,
          content: true,
          link: true,
          createdAt: true,
        },
      }),
      this._notifications.model.notifications.count({ where }),
    ]);

    return {
      notifications,
      total,
      page,
      limit,
      hasMore: skip + notifications.length < total,
    };
  }

  // The latest notifications, from `skip`. Reading them marks them read,
  // unless `markRead` is false (the next pages of the same reading).
  async getNotifications(
    organizationId: string,
    userId: string,
    page: { skip?: number; take?: number; markRead?: boolean } = {}
  ) {
    const { lastReadNotifications } = (await this.getLastReadNotification(
      userId
    ))!;

    if (page.markRead === false) {
      return {
        lastReadNotifications,
        notifications: await this.latest(organizationId, page.skip, page.take),
      };
    }

    await this._user.model.user.update({
      where: {
        id: userId,
      },
      data: {
        lastReadNotifications: new Date(),
      },
    });

    return {
      lastReadNotifications,
      notifications: await this.latest(organizationId, page.skip, page.take),
    };
  }

  private latest(organizationId: string, skip = 0, take = 10) {
    return this._notifications.model.notifications.findMany({
      orderBy: {
        createdAt: 'desc',
      },
      skip,
      take,
      where: {
        organizationId,
      },
      select: {
        createdAt: true,
        content: true,
        type: true,
        params: true,
      },
    });
  }
}
