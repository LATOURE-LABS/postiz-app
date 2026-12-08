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

@Injectable()
export class NotificationService {
  constructor(
    private _notificationRepository: NotificationsRepository,
    private _emailService: EmailService,
    private _organizationRepository: OrganizationRepository,
    private _temporalService: TemporalService
  ) {}

  getMainPageCount(organizationId: string, userId: string) {
    return this._notificationRepository.getMainPageCount(
      organizationId,
      userId
    );
  }

  getNotificationsPaginated(organizationId: string, page: number) {
    return this._notificationRepository.getNotificationsPaginated(
      organizationId,
      page
    );
  }

  async getNotifications(organizationId: string, userId: string) {
    const { notifications, ...rest } =
      await this._notificationRepository.getNotifications(
        organizationId,
        userId
      );
    return {
      ...rest,
      notifications: notifications.map((notification) => ({
        ...notification,
        type: notification.type || 'other',
      })),
    };
  }

  async inAppNotification(
    orgId: string,
    subject: string,
    message: string,
    sendEmail = false,
    digest = false,
    type: NotificationType = 'success',
    details?: NotificationDetails
  ) {
    await this._notificationRepository.createNotification(
      orgId,
      message,
      details
    );
    if (!sendEmail) {
      return;
    }

    if (digest) {
      try {
        await this._temporalService.client
          .getRawClient()
          ?.workflow.signalWithStart('digestEmailWorkflow', {
            workflowId: 'digest_email_workflow_' + orgId,
            signal: 'email',
            signalArgs: [
              [
                {
                  title: subject,
                  message,
                  type,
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

    await this.sendEmailsToOrg(orgId, subject, message, type);
  }

  async sendEmailsToOrg(
    orgId: string,
    subject: string,
    message: string,
    type?: NotificationType
  ) {
    const userOrg = await this._organizationRepository.getAllUsersOrgs(orgId);
    for (const user of userOrg?.users || []) {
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

  async sendEmail(to: string, subject: string, html: string, replyTo?: string) {
    await this._emailService.sendEmail(to, subject, html, 'top', replyTo);
  }

  hasEmailProvider() {
    return this._emailService.hasProvider();
  }
}
