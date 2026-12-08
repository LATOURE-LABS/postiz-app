import { Injectable } from '@nestjs/common';
import { NotificationsRepository } from '@gitroom/nestjs-libraries/database/prisma/notifications/notifications.repository';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { TemporalService } from 'nestjs-temporal-core';
import { TypedSearchAttributes } from '@temporalio/common';
import { organizationId } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import {
  emailLanguage,
  inLanguage,
  localizePostNotification,
} from '@gitroom/nestjs-libraries/emails/email.texts';
import {
  BrandActor,
  ChannelRef,
  CustomerAccessService,
} from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.service';
import { brandName } from '@gitroom/helpers/utils/brand';

export type NotificationType = 'success' | 'fail' | 'info';

// What an in-app notification is about, with the values the apps need to
// write it in their language. The ones without it are listed as `other`
// and only have their text.
export type NotificationDetails =
  | {
      type: 'publish_success';
      params: {
        network: string;
        channelName: string;
        postId?: string;
        url?: string;
      };
    }
  | {
      type: 'publish_error';
      params: {
        network: string;
        channelName: string;
        postId?: string;
        reason?: string;
      };
    }
  | {
      type: 'channel_refresh_needed';
      params: { network: string; channelName: string };
    }
  | { type: 'team_member_joined'; params: { name: string } };

// An e-mail waiting in the digest of the organization, with the channel it
// is about
export interface DigestEmail {
  message: string;
  title?: string;
  type: NotificationType;
  integrationId?: string;
}

// the notifications a limited member reads are looked for in pages
const LIST_SIZE = 10;
const LIST_PAGE = 50;
const LIST_PAGES = 5;

const channelOfParams = (params: unknown): ChannelRef => {
  const values = (params || {}) as Record<string, unknown>;
  return {
    integrationId:
      typeof values.integrationId === 'string' ? values.integrationId : null,
    postId: typeof values.postId === 'string' ? values.postId : null,
  };
};

@Injectable()
export class NotificationService {
  constructor(
    private _notificationRepository: NotificationsRepository,
    private _emailService: EmailService,
    private _organizationRepository: OrganizationRepository,
    private _temporalService: TemporalService,
    private _customerAccessService: CustomerAccessService
  ) {}

  // A member limited to some customers only counts and reads the
  // notifications of their channels, and those about no channel
  async getMainPageCount(actor: BrandActor) {
    const brands = await this._customerAccessService.brands(actor);
    if (!brands) {
      return this._notificationRepository.getMainPageCount(
        actor.org.id,
        actor.user.id
      );
    }

    const unread = await this._notificationRepository.getUnread(
      actor.org.id,
      actor.user.id
    );
    const sees = await this._customerAccessService.seesChannelItems(
      actor.org.id,
      brands,
      unread.map((notification) => channelOfParams(notification.params))
    );
    return { total: sees.filter(Boolean).length };
  }

  getNotificationsPaginated(organizationId: string, page: number) {
    return this._notificationRepository.getNotificationsPaginated(
      organizationId,
      page
    );
  }

  async getNotifications(actor: BrandActor) {
    const organizationId = actor.org.id;
    const userId = actor.user.id;
    const brands = await this._customerAccessService.brands(actor);
    const read = (page: { skip?: number; take?: number; markRead?: boolean }) =>
      this._notificationRepository.getNotifications(
        organizationId,
        userId,
        page
      );

    const first = await read({ take: brands ? LIST_PAGE : LIST_SIZE });
    let notifications = first.notifications;
    if (brands) {
      const list: typeof notifications = [];
      let page = first.notifications;
      for (let index = 0; ; index++) {
        const sees = await this._customerAccessService.seesChannelItems(
          organizationId,
          brands,
          page.map((notification) => channelOfParams(notification.params))
        );
        list.push(...page.filter((_n, position) => sees[position]));
        if (
          list.length >= LIST_SIZE ||
          page.length < LIST_PAGE ||
          index + 1 >= LIST_PAGES
        ) {
          break;
        }
        page = (
          await read({
            skip: (index + 1) * LIST_PAGE,
            take: LIST_PAGE,
            markRead: false,
          })
        ).notifications;
      }
      notifications = list.slice(0, LIST_SIZE);
    }

    return {
      lastReadNotifications: first.lastReadNotifications,
      notifications: notifications.map((notification) => ({
        ...notification,
        type: notification.type || 'other',
      })),
    };
  }

  // `channel`: the channel the notification is about, or the post it is
  // about. It is kept with the notification, and its e-mail only goes to the
  // members who see that channel.
  async inAppNotification(
    orgId: string,
    subject: string,
    message: string,
    sendEmail = false,
    digest = false,
    type: NotificationType = 'success',
    details?: NotificationDetails,
    channel?: ChannelRef
  ) {
    const integrationId = await this.channelOf(orgId, channel);
    await this._notificationRepository.createNotification(
      orgId,
      message,
      details,
      integrationId
    );
    if (!sendEmail) {
      return;
    }

    if (digest) {
      try {
        await this._temporalService.client
          .getRawClient()
          ?.workflow.signalWithStart('digestEmailWorkflowV2', {
            // a new id: the running digests of the first version keep
            // sending to everyone
            workflowId: 'digest_email_workflow_v2_' + orgId,
            signal: 'email',
            signalArgs: [
              [
                {
                  title: subject,
                  message,
                  type,
                  ...(integrationId ? { integrationId } : {}),
                },
              ],
            ],
            taskQueue: 'main',
            workflowIdConflictPolicy: 'USE_EXISTING',
            args: [{ organizationId: orgId }],
            typedSearchAttributes: new TypedSearchAttributes([
              {
                key: organizationId,
                value: orgId,
              },
            ]),
          });
      } catch (err) {}

      return;
    }

    await this.sendEmailsToOrg(orgId, subject, message, type, integrationId);
  }

  // never fails the notification: without a channel it goes to everyone
  private async channelOf(orgId: string, channel?: ChannelRef) {
    if (channel?.integrationId) {
      return channel.integrationId;
    }
    if (!channel?.postId) {
      return undefined;
    }
    try {
      return (
        (await this._customerAccessService.channelOfPost(
          orgId,
          channel.postId
        )) || undefined
      );
    } catch (err) {
      return undefined;
    }
  }

  // the members of the organization who receive the e-mails of a channel
  private async recipients(orgId: string, integrationId?: string) {
    const users =
      (await this._organizationRepository.getAllUsersOrgs(orgId))?.users || [];
    if (!integrationId) {
      return users;
    }

    const audience = await this._customerAccessService.channelAudience(
      orgId,
      integrationId,
      users.map((user) => ({ id: user.user.id, role: user.role }))
    );
    return users.filter((user) => audience.has(user.user.id));
  }

  async sendEmailsToOrg(
    orgId: string,
    subject: string,
    message: string,
    type?: NotificationType,
    integrationId?: string
  ) {
    for (const user of await this.recipients(orgId, integrationId)) {
      // 'info' type is always sent regardless of preferences
      if (type !== 'info') {
        // Filter users based on their email preferences
        if (type === 'success' && !user.user.sendSuccessEmails) {
          continue;
        }
        if (type === 'fail' && !user.user.sendFailureEmails) {
          continue;
        }
      }
      // the publishing notifications in the user's language
      const language = emailLanguage(user.user.language);
      const localized = localizePostNotification(subject, message, language);
      await this.sendEmail(
        user.user.email,
        localized?.subject || subject,
        localized ? inLanguage(language, localized.message) : message
      );
    }
  }

  // The e-mails of the hourly digest, one per member: those of the kinds
  // they receive, about the channels they see
  async digestEmails(orgId: string, batch: DigestEmail[]) {
    const users =
      (await this._organizationRepository.getAllUsersOrgs(orgId))?.users || [];
    const channels = [
      ...new Set(
        batch
          .map((email) => email.integrationId)
          .filter((id): id is string => !!id)
      ),
    ];
    const audiences = new Map<string, Set<string>>();
    for (const channel of channels) {
      audiences.set(
        channel,
        await this._customerAccessService.channelAudience(
          orgId,
          channel,
          users.map((user) => ({ id: user.user.id, role: user.role }))
        )
      );
    }

    const emails: { to: string; subject: string; html: string }[] = [];
    for (const user of users) {
      const toSend = batch.filter(
        (email) =>
          (email.type === 'info' ||
            (email.type === 'fail' && user.user.sendFailureEmails) ||
            (email.type === 'success' && user.user.sendSuccessEmails)) &&
          (!email.integrationId ||
            !!audiences.get(email.integrationId)?.has(user.user.id))
      );
      if (!toSend.length) {
        continue;
      }

      emails.push({
        to: user.user.email,
        subject:
          toSend.length === 1
            ? toSend[0].title || ''
            : `[${brandName()}] Your latest notifications`,
        html: toSend.map((email) => email.message).join('<br/>'),
      });
    }
    return emails;
  }

  async sendEmail(to: string, subject: string, html: string, replyTo?: string) {
    await this._emailService.sendEmail(to, subject, html, 'top', replyTo);
  }

  hasEmailProvider() {
    return this._emailService.hasProvider();
  }
}
