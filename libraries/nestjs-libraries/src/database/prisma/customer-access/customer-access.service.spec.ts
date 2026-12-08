import { describe, expect, it, vi } from 'vitest';
import {
  BrandAccessException,
  CustomerAccessService,
} from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.service';
import { CustomerAccessRepository } from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.repository';

const org = (role: string) => ({ id: 'org', users: [{ role }] });
const user = { id: 'user' };

const setup = (
  rows: { customerId: string; level: 'publish' | 'draft' }[] = [],
  data: {
    channels?: { id: string; customerId: string | null }[];
    posts?: {
      id: string;
      state: string;
      integration: { id: string; customerId: string | null };
    }[];
    customers?: string[];
    member?: boolean;
  } = {}
) => {
  const repository = {
    getAccess: vi.fn(async () => rows),
    getAccessOfMembers: vi.fn(async () =>
      rows.map((row) => ({ ...row, userId: user.id }))
    ),
    channelsCustomers: vi.fn(async (_org: string, ids: string[]) =>
      (data.channels || []).filter((channel) => ids.includes(channel.id))
    ),
    postsCustomers: vi.fn(
      async (_org: string, posts: { ids?: string[]; groups?: string[] }) =>
        (data.posts || []).filter((post) => posts.ids?.includes(post.id))
    ),
    existingCustomers: vi.fn(async (_org: string, ids: string[]) =>
      (data.customers || []).filter((id) => ids.includes(id)).map((id) => ({ id }))
    ),
    isMember: vi.fn(async () => (data.member === false ? null : { id: 'm' })),
    setAccess: vi.fn(async () => undefined),
    removeAccess: vi.fn(async () => ({ count: 0 })),
  };

  return {
    repository,
    service: new CustomerAccessService(
      repository as unknown as CustomerAccessRepository
    ),
  };
};

describe('CustomerAccessService', () => {
  describe('brands', () => {
    it('is not limited for an admin, without reading the rows', async () => {
      const { service, repository } = setup([
        { customerId: 'a', level: 'draft' },
      ]);
      expect(await service.brands({ org: org('ADMIN'), user })).toBeNull();
      expect(await service.brands({ org: org('SUPERADMIN'), user })).toBeNull();
      expect(repository.getAccess).not.toHaveBeenCalled();
    });

    it('is not limited for a member without rows', async () => {
      const { service } = setup([]);
      expect(await service.brands({ org: org('USER'), user })).toBeNull();
    });

    it('is the rows of a member who has some', async () => {
      const { service } = setup([{ customerId: 'a', level: 'publish' }]);
      expect(await service.brands({ org: org('USER'), user })).toEqual([
        { customerId: 'a', level: 'publish' },
      ]);
    });

    it('is not limited for the organization of the public API', async () => {
      const { service } = setup([{ customerId: 'a', level: 'draft' }]);
      expect(await service.brands({ org: { id: 'org' }, user })).toBeNull();
    });
  });

  describe('allows', () => {
    const { service } = setup();
    const brands = [
      { customerId: 'a', level: 'publish' as const },
      { customerId: 'b', level: 'draft' as const },
    ];

    it('allows everything when not limited', () => {
      expect(service.allows(null, null, 'publish')).toBe(true);
      expect(service.allows(null, 'z', 'publish')).toBe(true);
    });

    it('refuses another customer and the channels without customer', () => {
      expect(service.allows(brands, 'z', 'read')).toBe(false);
      expect(service.allows(brands, null, 'read')).toBe(false);
      expect(service.allows(brands, undefined, 'draft')).toBe(false);
    });

    it('allows drafts but not publishing with the draft level', () => {
      expect(service.allows(brands, 'b', 'read')).toBe(true);
      expect(service.allows(brands, 'b', 'draft')).toBe(true);
      expect(service.allows(brands, 'b', 'publish')).toBe(false);
    });

    it('allows everything with the publish level', () => {
      expect(service.allows(brands, 'a', 'read')).toBe(true);
      expect(service.allows(brands, 'a', 'draft')).toBe(true);
      expect(service.allows(brands, 'a', 'publish')).toBe(true);
    });
  });

  describe('lists', () => {
    it('filters by customer when limited, the channels without customer too', async () => {
      const { service } = setup([{ customerId: 'a', level: 'draft' }]);
      const actor = { org: org('USER'), user };
      const channels = [
        { id: '1', customerId: 'a' },
        { id: '2', customerId: 'b' },
        { id: '3', customerId: null },
      ];
      expect(
        service.visible(
          await service.brands(actor),
          channels,
          (channel) => channel.customerId
        )
      ).toEqual([{ id: '1', customerId: 'a' }]);
      expect(await service.customersFilter(actor)).toEqual(['a']);
    });

    it('keeps everything when not limited', async () => {
      const { service } = setup([]);
      const actor = { org: org('USER'), user };
      const channels = [{ id: '3', customerId: null }];
      expect(
        service.visible(
          await service.brands(actor),
          channels,
          (channel) => channel.customerId
        )
      ).toEqual(channels);
      expect(await service.customersFilter(actor)).toBeUndefined();
    });

    it('keeps the visible channels among ids', async () => {
      const { service } = setup([{ customerId: 'a', level: 'draft' }], {
        channels: [
          { id: '1', customerId: 'a' },
          { id: '2', customerId: 'b' },
        ],
      });
      expect(
        await service.visibleChannels({ org: org('USER'), user }, ['1', '2'])
      ).toEqual(['1']);
    });
  });

  describe('checks', () => {
    const data = {
      channels: [
        { id: 'ch-a', customerId: 'a' },
        { id: 'ch-b', customerId: 'b' },
        { id: 'ch-none', customerId: null },
      ],
      posts: [
        {
          id: 'draft-b',
          state: 'DRAFT',
          integration: { id: 'ch-b', customerId: 'b' },
        },
        {
          id: 'queued-b',
          state: 'QUEUE',
          integration: { id: 'ch-b', customerId: 'b' },
        },
        {
          id: 'published-a',
          state: 'PUBLISHED',
          integration: { id: 'ch-a', customerId: 'a' },
        },
      ],
    };
    const rows = [
      { customerId: 'a', level: 'publish' as const },
      { customerId: 'b', level: 'draft' as const },
    ];
    const actor = { org: org('USER'), user };

    it('passes for an admin without any query', async () => {
      const { service, repository } = setup(rows, data);
      await service.checkChannels(
        { org: org('ADMIN'), user },
        ['ch-none'],
        'publish'
      );
      await service.checkPosts(
        { org: org('ADMIN'), user },
        { ids: ['queued-b'] },
        'write'
      );
      expect(repository.channelsCustomers).not.toHaveBeenCalled();
      expect(repository.postsCustomers).not.toHaveBeenCalled();
    });

    it('refuses a channel of another customer or without customer with a 403', async () => {
      const { service } = setup(rows, data);
      await expect(
        service.checkChannels(actor, ['ch-none'], 'read')
      ).rejects.toBeInstanceOf(BrandAccessException);
      const error = await service
        .checkChannels(actor, ['ch-a', 'ch-none'], 'read')
        .catch((err) => err);
      expect(error.getStatus()).toBe(403);
      expect(error.getResponse()).toEqual({
        message: expect.any(String),
        section: 'brand_access',
      });
    });

    it('lets the draft level save drafts but not schedule', async () => {
      const { service } = setup(rows, data);
      await expect(
        service.checkChannels(actor, ['ch-b'], 'draft')
      ).resolves.toBeUndefined();
      await expect(
        service.checkChannels(actor, ['ch-b'], 'publish')
      ).rejects.toBeInstanceOf(BrandAccessException);
      await expect(
        service.checkChannels(actor, ['ch-a', 'ch-b'], 'publish')
      ).rejects.toBeInstanceOf(BrandAccessException);
    });

    it('leaves unknown channels to the route', async () => {
      const { service } = setup(rows, data);
      await expect(
        service.checkChannels(actor, ['missing'], 'publish')
      ).resolves.toBeUndefined();
    });

    it('lets the draft level change a draft, not a scheduled post', async () => {
      const { service } = setup(rows, data);
      await expect(
        service.checkPosts(actor, { ids: ['draft-b'] }, 'write')
      ).resolves.toBeUndefined();
      await expect(
        service.checkPosts(actor, { ids: ['queued-b'] }, 'write')
      ).rejects.toBeInstanceOf(BrandAccessException);
      await expect(
        service.checkPosts(actor, { ids: ['draft-b'] }, 'publish')
      ).rejects.toBeInstanceOf(BrandAccessException);
      await expect(
        service.checkPosts(actor, { ids: ['queued-b'] }, 'read')
      ).resolves.toBeUndefined();
    });

    it('lets the publish level change a published post', async () => {
      const { service } = setup(rows, data);
      await expect(
        service.checkPosts(actor, { ids: ['published-a'] }, 'write')
      ).resolves.toBeUndefined();
    });

    it('checks a customer and what is not limited to customers', async () => {
      const { service } = setup(rows, data);
      await expect(
        service.checkCustomer(actor, 'a', 'publish')
      ).resolves.toBeUndefined();
      await expect(
        service.checkCustomer(actor, 'b', 'publish')
      ).rejects.toBeInstanceOf(BrandAccessException);
      await expect(service.checkNotLimited(actor)).rejects.toBeInstanceOf(
        BrandAccessException
      );
      await expect(
        service.checkNotLimited({ org: org('ADMIN'), user })
      ).resolves.toBeUndefined();
    });
  });

  describe('team', () => {
    it('saves one row per customer of the organization', async () => {
      const { service, repository } = setup([], { customers: ['a', 'b'] });
      expect(
        await service.setMemberBrands('org', 'user', [
          { customerId: 'a', level: 'draft' },
          { customerId: 'a', level: 'publish' },
          { customerId: 'b', level: 'draft' },
        ])
      ).toEqual({
        brands: [
          { customerId: 'a', level: 'publish' },
          { customerId: 'b', level: 'draft' },
        ],
      });
      expect(repository.setAccess).toHaveBeenCalledWith('org', 'user', [
        { customerId: 'a', level: 'publish' },
        { customerId: 'b', level: 'draft' },
      ]);
    });

    it('refuses a customer of another organization', async () => {
      const { service, repository } = setup([], { customers: ['a'] });
      await expect(
        service.setMemberBrands('org', 'user', [
          { customerId: 'other', level: 'draft' },
        ])
      ).rejects.toMatchObject({ status: 400 });
      expect(repository.setAccess).not.toHaveBeenCalled();
    });

    it('refuses someone who is not a member', async () => {
      const { service } = setup([], { customers: ['a'], member: false });
      await expect(
        service.setMemberBrands('org', 'user', [])
      ).rejects.toMatchObject({ status: 404 });
    });

    it('clears the rows with an empty list', async () => {
      const { service, repository } = setup([], { customers: ['a'] });
      expect(await service.setMemberBrands('org', 'user', [])).toEqual({
        brands: [],
      });
      expect(repository.setAccess).toHaveBeenCalledWith('org', 'user', []);
    });

    it('gives the brands of an invitation without failing on a deleted customer', async () => {
      const { service, repository } = setup([], { customers: ['a'] });
      await service.applyInvitationBrands('org', 'user', [
        { customerId: 'a', level: 'draft' },
        { customerId: 'gone', level: 'publish' },
        { customerId: 'a', level: 'owner' },
        'junk',
      ]);
      expect(repository.setAccess).toHaveBeenCalledWith('org', 'user', [
        { customerId: 'a', level: 'draft' },
      ]);
    });

    it('groups the rows by member', async () => {
      const { service } = setup([{ customerId: 'a', level: 'draft' }]);
      const brands = await service.teamBrands('org', ['user', 'other']);
      expect(brands.get('user')).toEqual([{ customerId: 'a', level: 'draft' }]);
      expect(brands.get('other')).toBeUndefined();
    });
  });
});
