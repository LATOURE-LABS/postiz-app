import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { InboxItemStatus } from '@prisma/client';

@Injectable()
export class InboxRepository {
  constructor(
    private _inboxItemState: PrismaRepository<'inboxItemState'>,
    private _post: PrismaRepository<'post'>
  ) {}

  // the posts the channel published here since `since`, newest first
  publishedPosts(orgId: string, integrationId: string, since: Date, take: number) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        integrationId,
        state: 'PUBLISHED',
        publishDate: {
          gte: since,
        },
        deletedAt: null,
        parentPostId: null,
        releaseId: {
          not: null,
        },
        NOT: {
          releaseId: 'missing',
        },
      },
      orderBy: {
        publishDate: 'desc',
      },
      take,
      select: {
        id: true,
        content: true,
        image: true,
        releaseId: true,
        releaseURL: true,
      },
    });
  }

  states(orgId: string, itemIds: string[]) {
    if (!itemIds.length) {
      return Promise.resolve([]);
    }

    return this._inboxItemState.model.inboxItemState.findMany({
      where: {
        organizationId: orgId,
        itemId: {
          in: itemIds,
        },
      },
      select: {
        itemId: true,
        status: true,
      },
    });
  }

  setStatus(orgId: string, itemId: string, status: InboxItemStatus) {
    return this._inboxItemState.model.inboxItemState.upsert({
      where: {
        organizationId_itemId: {
          organizationId: orgId,
          itemId,
        },
      },
      create: {
        organizationId: orgId,
        itemId,
        status,
      },
      update: {
        status,
      },
      select: {
        status: true,
      },
    });
  }

  // unread (never seen or set back to unread) becomes read, done stays done
  async markRead(orgId: string, itemIds: string[]) {
    if (!itemIds.length) {
      return;
    }

    await this._inboxItemState.model.inboxItemState.updateMany({
      where: {
        organizationId: orgId,
        itemId: {
          in: itemIds,
        },
        status: 'unread',
      },
      data: {
        status: 'read',
      },
    });
    await this._inboxItemState.model.inboxItemState.createMany({
      data: itemIds.map((itemId) => ({
        organizationId: orgId,
        itemId,
        status: 'read' as const,
      })),
      skipDuplicates: true,
    });
  }
}
