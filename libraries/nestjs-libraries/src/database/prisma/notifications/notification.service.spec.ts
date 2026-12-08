import { describe, expect, it, vi } from 'vitest';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { NotificationsRepository } from '@gitroom/nestjs-libraries/database/prisma/notifications/notifications.repository';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { TemporalService } from 'nestjs-temporal-core';
import { CustomerAccessService } from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.service';
import { CustomerAccessRepository } from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.repository';

// channel 'a1' belongs to customer 'a', 'b1' to 'b', 'n1' to no customer;
// post 'pb' is on 'b1'
const channels = [
  { id: 'a1', customerId: 'a' },
  { id: 'b1', customerId: 'b' },
  { id: 'n1', customerId: null },
];
const posts = [{ id: 'pb', integrationId: 'b1' }];

// 'limited' only sees customer 'a', 'free' is a member without rows
const rows: Record<
  string,
  { customerId: string; level: 'publish' | 'draft' }[]
> = {
  limited: [{ customerId: 'a', level: 'draft' }],
};

const members = [
  { role: 'ADMIN', id: 'admin' },
  { role: 'USER', id: 'limited' },
  { role: 'USER', id: 'free' },
].map(({ role, id }) => ({
  role,
  user: {
    id,
    email: `${id}@example.test`,
    sendSuccessEmails: true,
    sendFailureEmails: true,
    language: 'en',
  },
}));

type Row = {
  createdAt: Date;
  content: string;
  type: string | null;
  params: any;
};

const notification = (content: string, params: any = null): Row => ({
  createdAt: new Date(),
  content,
  type: params ? 'publish_error' : null,
  params,
});

const setup = (list: Row[] = []) => {
  const accessRepository = {
    getAccess: vi.fn(
      async (_org: string, userId: string) => rows[userId] || []
    ),
    getAccessOfMembers: vi.fn(async (_org: string, ids: string[]) =>
      ids.flatMap((userId) =>
        (rows[userId] || []).map((row) => ({ ...row, userId }))
      )
    ),
    channelsCustomers: vi.fn(async (_org: string, ids: string[]) =>
      channels.filter((channel) => ids.includes(channel.id))
    ),
    postsChannels: vi.fn(async (_org: string, ids: string[]) =>
      posts.filter((post) => ids.includes(post.id))
    ),
  };
  const repository = {
    getMainPageCount: vi.fn(async () => ({ total: list.length })),
    getUnread: vi.fn(async () => list),
    getNotifications: vi.fn(
      async (
        _org: string,
        _user: string,
        page: { skip?: number; take?: number } = {}
      ) => ({
        lastReadNotifications: new Date(0),
        notifications: list.slice(
          page.skip || 0,
          (page.skip || 0) + (page.take || 10)
        ),
      })
    ),
    createNotification: vi.fn(async () => undefined),
  };
  const organizations = {
    getAllUsersOrgs: vi.fn(async () => ({ users: members })),
  };
  const email = { sendEmail: vi.fn(async () => undefined) };
  const signalWithStart = vi.fn(async () => undefined);
  const temporal = {
    client: { getRawClient: () => ({ workflow: { signalWithStart } }) },
  };

  const service = new NotificationService(
    repository as unknown as NotificationsRepository,
    email as unknown as EmailService,
    organizations as unknown as OrganizationRepository,
    temporal as unknown as TemporalService,
    new CustomerAccessService(
      accessRepository as unknown as CustomerAccessRepository
    )
  );
  return { service, repository, email, signalWithStart };
};

const actor = (role: string, id: string) => ({
  org: { id: 'org', users: [{ role }] },
  user: { id },
});

const list = [
  notification('on a', { integrationId: 'a1' }),
  notification('on b', { integrationId: 'b1' }),
  notification('on no customer', { integrationId: 'n1' }),
  notification('team'),
  notification('post on b, before the channel was kept', { postId: 'pb' }),
  notification('post deleted for good', { postId: 'gone' }),
];

describe('NotificationService and the access to customers', () => {
  describe('the list', () => {
    it('is not filtered for an admin or a member without rows', async () => {
      for (const who of [actor('ADMIN', 'admin'), actor('USER', 'free')]) {
        const { service, repository } = setup(list);
        const { notifications } = await service.getNotifications(who);
        expect(notifications).toHaveLength(list.length);
        expect(repository.getNotifications).toHaveBeenCalledTimes(1);
      }
    });

    it('keeps the notifications of the customers of a limited member, and those about no channel', async () => {
      const { service } = setup(list);
      const { notifications } = await service.getNotifications(
        actor('USER', 'limited')
      );
      expect(notifications.map((n) => n.content)).toEqual([
        'on a',
        'team',
        'post deleted for good',
      ]);
      expect(notifications.find((n) => n.content === 'team')?.type).toBe(
        'other'
      );
    });

    it('reads the next pages, without marking them read again, until it has 10', async () => {
      const hidden = Array.from({ length: 50 }, (_v, i) =>
        notification(`hidden ${i}`, { integrationId: 'b1' })
      );
      const shown = Array.from({ length: 12 }, (_v, i) =>
        notification(`shown ${i}`, { integrationId: 'a1' })
      );
      const { service, repository } = setup([...hidden, ...shown]);
      const { notifications } = await service.getNotifications(
        actor('USER', 'limited')
      );
      expect(notifications.map((n) => n.content)).toEqual(
        shown.slice(0, 10).map((n) => n.content)
      );
      expect(repository.getNotifications).toHaveBeenCalledTimes(2);
      expect(repository.getNotifications.mock.calls[1][2]).toEqual({
        skip: 50,
        take: 50,
        markRead: false,
      });
    });
  });

  describe('the count', () => {
    it('counts only what a limited member sees', async () => {
      const { service, repository } = setup(list);
      expect(await service.getMainPageCount(actor('USER', 'limited'))).toEqual({
        total: 3,
      });
      expect(repository.getMainPageCount).not.toHaveBeenCalled();
    });

    it('is the usual count for an admin', async () => {
      const { service, repository } = setup(list);
      expect(await service.getMainPageCount(actor('ADMIN', 'admin'))).toEqual({
        total: list.length,
      });
      expect(repository.getUnread).not.toHaveBeenCalled();
    });
  });

  describe('the e-mails', () => {
    it('sends the e-mail of a channel only to the members who see it', async () => {
      const { service, email, repository } = setup();
      await service.inAppNotification(
        'org',
        'Error',
        'An error',
        true,
        false,
        'fail',
        undefined,
        { postId: 'pb' }
      );
      expect(repository.createNotification).toHaveBeenCalledWith(
        'org',
        'An error',
        undefined,
        'b1'
      );
      expect(email.sendEmail.mock.calls.map((call: any[]) => call[0])).toEqual([
        'admin@example.test',
        'free@example.test',
      ]);
    });

    it('sends the e-mails without channel to everyone, as before', async () => {
      const { service, email } = setup();
      await service.inAppNotification(
        'org',
        'Team',
        'Team',
        true,
        false,
        'info'
      );
      expect(email.sendEmail).toHaveBeenCalledTimes(3);
    });

    it('sends the channel to the digest, which writes it only for the members who see it', async () => {
      const { service, signalWithStart } = setup();
      await service.inAppNotification(
        'org',
        'Published',
        'Published on b',
        true,
        true,
        'success',
        undefined,
        { integrationId: 'b1' }
      );
      const [workflow, options] = signalWithStart.mock.calls[0] as any[];
      expect(workflow).toBe('digestEmailWorkflowV2');
      expect(options.signalArgs[0][0].integrationId).toBe('b1');

      const emails = await service.digestEmails('org', [
        {
          title: 'Published',
          message: 'Published on b',
          type: 'success',
          integrationId: 'b1',
        },
        {
          title: 'Published',
          message: 'Published on a',
          type: 'success',
          integrationId: 'a1',
        },
        { title: 'Info', message: 'For everyone', type: 'info' },
      ]);
      const of = (id: string) =>
        emails.find((e) => e.to === `${id}@example.test`)?.html;
      expect(of('admin')).toBe(
        'Published on b<br/>Published on a<br/>For everyone'
      );
      expect(of('free')).toBe(
        'Published on b<br/>Published on a<br/>For everyone'
      );
      expect(of('limited')).toBe('Published on a<br/>For everyone');
    });
  });
});
