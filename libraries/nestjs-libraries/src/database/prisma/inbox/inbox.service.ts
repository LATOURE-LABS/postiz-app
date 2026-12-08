import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import dayjs from 'dayjs';
import { Integration } from '@prisma/client';
import { InboxRepository } from '@gitroom/nestjs-libraries/database/prisma/inbox/inbox.repository';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import {
  InboxComment,
  InboxReply,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import {
  Disconnect,
  NotEnoughScopes,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { timer } from '@gitroom/helpers/utils/timer';

export type InboxStatus = 'unread' | 'read' | 'done';
export type InboxErrorReason = 'refresh_needed' | 'missing_permission' | 'error';

export interface InboxItem {
  id: string; // `${integrationId}:${commentId}`
  integrationId: string;
  customerId: string | null;
  post: {
    id: string | null;
    externalId: string;
    url: string | null;
    excerpt: string;
    image: string | null;
  };
  author: { name: string; picture: string | null; externalId: string | null };
  text: string;
  createdAt: string;
  status: InboxStatus;
  replies: InboxReply[];
  hidden: boolean;
  canReply: boolean;
  canHide: boolean;
}

type CachedItem = Omit<InboxItem, 'status'>;

// The comments last read on a channel. Read again after 2 minutes; kept a
// week for the unread count and "read all", which never call the networks.
interface InboxCache {
  fetchedAt: number;
  items: CachedItem[];
}

export interface InboxFilter {
  integrationId?: string;
  customerId?: string;
  // the customers the member is limited to, undefined when not limited
  customers?: string[];
}

type InboxChannel = Omit<Integration, 'token' | 'refreshToken'>;

const LIVE_MS = 2 * 60 * 1000;
const KEEP_SECONDS = 7 * 24 * 3600;
const PAGE_SIZE = 30;
const POST_DAYS = 30;
const POSTS_PER_CHANNEL = 25;

// The comments under the posts the channels published here, read live from
// the networks that have them (provider inboxComments), with a status kept
// per organization (InboxItemState)
@Injectable()
export class InboxService {
  constructor(
    private _inboxRepository: InboxRepository,
    private _integrationService: IntegrationService,
    private _integrationManager: IntegrationManager,
    private _refreshIntegrationService: RefreshIntegrationService
  ) {}

  private cacheKey(orgId: string, integrationId: string) {
    return `inbox:${orgId}:${integrationId}`;
  }

  private async cached(orgId: string, integrationId: string) {
    try {
      const value = await ioRedis.get(this.cacheKey(orgId, integrationId));
      return value ? (JSON.parse(value) as InboxCache) : undefined;
    } catch (err) {
      return undefined;
    }
  }

  private saveCache(orgId: string, integrationId: string, cache: InboxCache) {
    return ioRedis.set(
      this.cacheKey(orgId, integrationId),
      JSON.stringify(cache),
      'EX',
      KEEP_SECONDS
    );
  }

  // `${integrationId}:${commentId}`, a comment id can hold ":" itself
  parseId(itemId: string) {
    const at = (itemId || '').indexOf(':');
    if (at < 1 || at === itemId.length - 1) {
      throw new NotFoundException('Comment not found');
    }
    return {
      integrationId: itemId.slice(0, at),
      commentId: itemId.slice(at + 1),
    };
  }

  // the connected channels whose network has an inbox
  async channels(orgId: string, filter: InboxFilter): Promise<InboxChannel[]> {
    return (await this._integrationService.getIntegrationsList(orgId)).filter(
      (channel) =>
        !channel.disabled &&
        !channel.inBetweenSteps &&
        !!this._integrationManager.getSocialIntegration(
          channel.providerIdentifier
        )?.inboxComments &&
        (!filter.integrationId || channel.id === filter.integrationId) &&
        (!filter.customerId || channel.customerId === filter.customerId) &&
        (!filter.customers ||
          (!!channel.customerId &&
            filter.customers.includes(channel.customerId)))
    );
  }

  private toItem(
    channel: InboxChannel,
    post:
      | {
          id: string;
          content: string;
          image: string | null;
          releaseId: string | null;
          releaseURL: string | null;
        }
      | undefined,
    comment: InboxComment
  ): CachedItem {
    let media: { path?: string; thumbnail?: string } | undefined;
    try {
      media = JSON.parse(post?.image || '[]')?.[0];
    } catch (err) {
      media = undefined;
    }

    return {
      id: `${channel.id}:${comment.id}`,
      integrationId: channel.id,
      customerId: channel.customerId || null,
      post: {
        id: post?.id || null,
        externalId: comment.postId,
        url: post?.releaseURL || null,
        // by characters, so an emoji is never cut in half
        excerpt: Array.from(
          stripHtmlValidation('normal', post?.content || '', true)
        )
          .slice(0, 140)
          .join(''),
        image: media?.thumbnail || media?.path || null,
      },
      author: comment.author,
      text: comment.text,
      createdAt: comment.createdAt,
      replies: comment.replies,
      hidden: comment.hidden,
      canReply: comment.canReply,
      canHide: comment.canHide,
    };
  }

  // The channel's comments: from the cache when read less than 2 minutes
  // ago, else from the network. A failure keeps the last items it read.
  private async channelItems(
    orgId: string,
    channel: InboxChannel
  ): Promise<{ items: CachedItem[]; error?: InboxErrorReason }> {
    const cache = await this.cached(orgId, channel.id);
    if (cache && Date.now() - cache.fetchedAt < LIVE_MS) {
      return { items: cache.items };
    }

    const stale = cache?.items || [];
    if (channel.refreshNeeded) {
      return { items: stale, error: 'refresh_needed' };
    }

    const provider = this._integrationManager.getSocialIntegration(
      channel.providerIdentifier
    );
    const scopes = this._integrationService.getGrantedScopes(channel);
    if (provider.inboxAllowed && !provider.inboxAllowed(scopes)) {
      return { items: [], error: 'missing_permission' };
    }

    try {
      const integration = await this._integrationService.getIntegrationById(
        orgId,
        channel.id
      );
      if (!integration) {
        return { items: [] };
      }

      if (
        dayjs(integration.tokenExpiration).isBefore(dayjs()) &&
        !provider.noRefreshBeforeCall
      ) {
        const data = await this._refreshIntegrationService.refresh(
          integration
        );
        if (!data || !data.accessToken) {
          return { items: stale, error: 'refresh_needed' };
        }
        integration.token = data.accessToken;
        if (provider.refreshWait) {
          await timer(10000);
        }
      }

      const posts = await this._inboxRepository.publishedPosts(
        orgId,
        channel.id,
        dayjs().subtract(POST_DAYS, 'day').toDate(),
        POSTS_PER_CHANNEL
      );
      const comments = posts.length
        ? await provider.inboxComments!(
            integration,
            posts.map((post) => post.releaseId!),
            scopes
          )
        : [];

      const items = comments.map((comment) =>
        this.toItem(
          channel,
          posts.find((post) => post.releaseId === comment.postId),
          comment
        )
      );
      await this.saveCache(orgId, channel.id, {
        fetchedAt: Date.now(),
        items,
      });
      return { items };
    } catch (err) {
      if (err instanceof NotEnoughScopes) {
        return { items: stale, error: 'missing_permission' };
      }
      if (err instanceof RefreshToken || err instanceof Disconnect) {
        return { items: stale, error: 'refresh_needed' };
      }
      console.error(
        `[inbox] could not read the comments of ${channel.id}:`,
        (err as Error)?.message
      );
      return { items: stale, error: 'error' };
    }
  }

  private async withStatus(orgId: string, items: CachedItem[]) {
    const states = new Map(
      (
        await this._inboxRepository.states(
          orgId,
          items.map((item) => item.id)
        )
      ).map((state) => [state.itemId, state.status as InboxStatus])
    );
    return items.map(
      (item): InboxItem => ({
        ...item,
        status: states.get(item.id) || 'unread',
      })
    );
  }

  private encodeCursor(item: InboxItem) {
    return Buffer.from(JSON.stringify([item.createdAt, item.id])).toString(
      'base64url'
    );
  }

  private decodeCursor(cursor?: string) {
    if (!cursor) {
      return undefined;
    }
    try {
      const [createdAt, id] = JSON.parse(
        Buffer.from(cursor, 'base64url').toString('utf8')
      );
      if (typeof createdAt === 'string' && typeof id === 'string') {
        return { createdAt, id };
      }
    } catch (err) {
      /** invalid **/
    }
    throw new BadRequestException('Invalid cursor');
  }

  // newest first, 30 per page; a channel that fails is in errors
  async list(
    orgId: string,
    filter: InboxFilter,
    status: InboxStatus | 'open' | 'all' = 'all',
    cursor?: string
  ) {
    const after = this.decodeCursor(cursor);
    const channels = await this.channels(orgId, filter);
    const read = await Promise.all(
      channels.map(async (channel) => ({
        channel,
        ...(await this.channelItems(orgId, channel)),
      }))
    );

    const all = (
      await this.withStatus(
        orgId,
        read.flatMap((channel) => channel.items)
      )
    )
      .filter(
        (item) =>
          status === 'all' ||
          (status === 'open' ? item.status !== 'done' : item.status === status)
      )
      .sort((a, b) =>
        a.createdAt === b.createdAt
          ? b.id.localeCompare(a.id)
          : b.createdAt.localeCompare(a.createdAt)
      )
      .filter(
        (item) =>
          !after ||
          item.createdAt < after.createdAt ||
          (item.createdAt === after.createdAt && item.id < after.id)
      );

    const items = all.slice(0, PAGE_SIZE);
    return {
      items,
      nextCursor:
        all.length > PAGE_SIZE ? this.encodeCursor(items[items.length - 1]) : null,
      errors: read
        .filter((channel) => channel.error)
        .map((channel) => ({
          integrationId: channel.channel.id,
          reason: channel.error!,
        })),
    };
  }

  // from what was last read, never from the networks
  async count(orgId: string, filter: InboxFilter) {
    const channels = await this.channels(orgId, filter);
    const items = (
      await Promise.all(
        channels.map(
          async (channel) =>
            (await this.cached(orgId, channel.id))?.items || []
        )
      )
    ).flat();

    return {
      unread: (await this.withStatus(orgId, items)).filter(
        (item) => item.status === 'unread'
      ).length,
    };
  }

  async readAll(orgId: string, filter: InboxFilter) {
    const channels = await this.channels(orgId, filter);
    const ids = (
      await Promise.all(
        channels.map(
          async (channel) =>
            (await this.cached(orgId, channel.id))?.items || []
        )
      )
    )
      .flat()
      .map((item) => item.id);

    await this._inboxRepository.markRead(orgId, ids);
    return { success: true };
  }

  async setStatus(orgId: string, itemId: string, status: InboxStatus) {
    const { integrationId } = this.parseId(itemId);
    if (!(await this._integrationService.getIntegrationById(orgId, integrationId))) {
      throw new NotFoundException('Comment not found');
    }

    return this._inboxRepository.setStatus(orgId, itemId, status);
  }

  // the comment as last read, with its channel
  private async item(orgId: string, itemId: string) {
    const { integrationId, commentId } = this.parseId(itemId);
    const cache = await this.cached(orgId, integrationId);
    const item = cache?.items.find((one) => one.id === itemId);
    const integration = item
      ? await this._integrationService.getIntegrationById(orgId, integrationId)
      : undefined;
    if (!cache || !item || !integration || integration.deletedAt) {
      throw new NotFoundException('Comment not found');
    }

    return {
      cache,
      item,
      integration,
      commentId,
      provider: this._integrationManager.getSocialIntegration(
        integration.providerIdentifier
      ),
    };
  }

  // the network refused: 400 { message, reason } with the reason of the list
  private refused(err: unknown): never {
    const reason: InboxErrorReason =
      err instanceof NotEnoughScopes
        ? 'missing_permission'
        : err instanceof RefreshToken || err instanceof Disconnect
        ? 'refresh_needed'
        : 'error';
    throw new HttpException(
      { message: 'The network refused the action', reason },
      HttpStatus.BAD_REQUEST
    );
  }

  async reply(orgId: string, itemId: string, text: string) {
    const { cache, item, integration, commentId, provider } = await this.item(
      orgId,
      itemId
    );
    if (!item.canReply || !provider?.inboxReply) {
      throw new BadRequestException('This comment cannot be answered');
    }

    let id: string;
    try {
      ({ id } = await provider.inboxReply(
        integration,
        { id: commentId, postId: item.post.externalId },
        text
      ));
    } catch (err) {
      this.refused(err);
    }

    const reply: InboxReply = {
      id: String(id),
      text,
      createdAt: new Date().toISOString(),
      fromPage: true,
      authorName: integration.customName || integration.name,
    };
    item.replies = [...item.replies, reply];
    await this.saveCache(orgId, integration.id, cache);
    await this._inboxRepository.setStatus(orgId, itemId, 'read');
    return reply;
  }

  async hide(orgId: string, itemId: string, hidden: boolean) {
    const { cache, item, integration, commentId, provider } = await this.item(
      orgId,
      itemId
    );
    if (!item.canHide || !provider?.inboxHide) {
      throw new BadRequestException('This comment cannot be hidden');
    }

    try {
      await provider.inboxHide(integration, commentId, hidden);
    } catch (err) {
      this.refused(err);
    }

    item.hidden = hidden;
    await this.saveCache(orgId, integration.id, cache);
    return { hidden };
  }
}
