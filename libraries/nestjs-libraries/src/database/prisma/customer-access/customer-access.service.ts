import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { CustomerAccessRepository } from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.repository';

export type BrandLevel = 'publish' | 'draft';

export interface BrandAccess {
  customerId: string;
  level: BrandLevel;
}

// What an action needs on a customer: to see it, to save drafts on it, or
// everything (schedule, publish, delete what is scheduled or published)
export type BrandNeed = 'read' | 'draft' | 'publish';

// The organization of the request, whose `users` holds the member's own row
// (the auth middleware loads it), and the member
export interface BrandActor {
  org: { id: string };
  user: { id: string };
}

// what an item is about: a channel, or a post of a channel
export interface ChannelRef {
  integrationId?: string | null;
  postId?: string | null;
}

// 403 { message, section: 'brand_access' }
export class BrandAccessException extends HttpException {
  constructor(message = 'You do not have access to this brand.') {
    super({ message, section: 'brand_access' }, HttpStatus.FORBIDDEN);
  }
}

// The access of a member to the customers (brands) of the organization, in
// one place for every route. Admins work on every customer, and so does a
// member without any access row. A member with rows only sees those
// customers, and none of the channels without customer. The public API acts
// for the organization and is never limited by it.
@Injectable()
export class CustomerAccessService {
  constructor(private _customerAccessRepository: CustomerAccessRepository) {}

  // null: every customer
  async brands(actor: BrandActor): Promise<BrandAccess[] | null> {
    const role = (actor.org as { users?: { role?: string }[] })?.users?.[0]
      ?.role;
    if (role !== 'USER') {
      return null;
    }

    const rows = await this._customerAccessRepository.getAccess(
      actor.org.id,
      actor.user.id
    );
    return rows.length ? rows : null;
  }

  // whether the access allows the action on a customer (null: no customer)
  allows(
    brands: BrandAccess[] | null,
    customerId: string | null | undefined,
    need: BrandNeed
  ) {
    if (!brands) {
      return true;
    }

    const access = customerId
      ? brands.find((brand) => brand.customerId === customerId)
      : undefined;
    if (!access) {
      return false;
    }

    return need !== 'publish' || access.level === 'publish';
  }

  // the customers the member is limited to, undefined when not limited
  async customersFilter(actor: BrandActor) {
    const brands = await this.brands(actor);
    return brands ? brands.map((brand) => brand.customerId) : undefined;
  }

  // the items the member can see, by their customer
  visible<T>(
    brands: BrandAccess[] | null,
    list: T[],
    customerOf: (item: T) => string | null | undefined
  ) {
    return brands
      ? list.filter((item) => this.allows(brands, customerOf(item), 'read'))
      : list;
  }

  // the channels among these ids the member can see
  async visibleChannels(actor: BrandActor, integrationIds: string[]) {
    const brands = await this.brands(actor);
    const ids = [...new Set(integrationIds.filter(Boolean))];
    if (!brands || !ids.length) {
      return ids;
    }

    return (
      await this._customerAccessRepository.channelsCustomers(actor.org.id, ids)
    )
      .filter((channel) => this.allows(brands, channel.customerId, 'read'))
      .map((channel) => channel.id);
  }

  // Things about a channel (notifications): the channel is given, or found
  // from the post it is about. Whether the access sees each item; an item
  // about no channel, or about a post that no longer exists, is always seen.
  async seesChannelItems(
    orgId: string,
    brands: BrandAccess[] | null,
    items: ChannelRef[]
  ): Promise<boolean[]> {
    if (!brands) {
      return items.map(() => true);
    }

    const channelOf = await this.channelsOfRefs(orgId, items);
    const channels = [...new Set([...channelOf.values()])];
    const customers = new Map(
      (channels.length
        ? await this._customerAccessRepository.channelsCustomers(
            orgId,
            channels
          )
        : []
      ).map((channel) => [channel.id, channel.customerId])
    );

    return items.map((_item, index) => {
      const channel = channelOf.get(index);
      return !channel || this.allows(brands, customers.get(channel), 'read');
    });
  }

  // the channel of a post, undefined when the post doesn't exist
  async channelOfPost(orgId: string, postId: string) {
    return (await this.channelsOfRefs(orgId, [{ postId }])).get(0);
  }

  // The members, among these, who see a channel: the admins, the members
  // without access rows, and the members with access to its customer
  async channelAudience(
    orgId: string,
    integrationId: string,
    members: { id: string; role?: string | null }[]
  ) {
    const limited = members
      .filter((member) => member.role === 'USER')
      .map((member) => member.id);
    const rows = await this.teamBrands(orgId, limited);
    const customerId = rows.size
      ? (
          await this._customerAccessRepository.channelsCustomers(orgId, [
            integrationId,
          ])
        )[0]?.customerId
      : undefined;

    return new Set(
      members
        .filter(
          (member) =>
            member.role !== 'USER' ||
            this.allows(rows.get(member.id) || null, customerId, 'read')
        )
        .map((member) => member.id)
    );
  }

  // by the index of each item, its channel when it has one
  private async channelsOfRefs(orgId: string, items: ChannelRef[]) {
    const postIds = [
      ...new Set(
        items
          .filter((item) => !item.integrationId && item.postId)
          .map((item) => item.postId as string)
      ),
    ];
    const ofPost = new Map(
      (postIds.length
        ? await this._customerAccessRepository.postsChannels(orgId, postIds)
        : []
      ).map((post) => [post.id, post.integrationId])
    );

    const channelOf = new Map<number, string>();
    items.forEach((item, index) => {
      const channel =
        item.integrationId || (item.postId && ofPost.get(item.postId));
      if (channel) {
        channelOf.set(index, channel);
      }
    });
    return channelOf;
  }

  async checkCustomer(actor: BrandActor, customerId: string, need: BrandNeed) {
    const brands = await this.brands(actor);
    if (!this.allows(brands, customerId, need)) {
      throw new BrandAccessException();
    }
  }

  // Channels that don't exist are left to the route (its usual 404)
  async checkChannels(
    actor: BrandActor,
    integrationIds: string[],
    need: BrandNeed
  ) {
    const brands = await this.brands(actor);
    const ids = [...new Set(integrationIds.filter(Boolean))];
    if (!brands || !ids.length) {
      return;
    }

    const channels = await this._customerAccessRepository.channelsCustomers(
      actor.org.id,
      ids
    );
    if (
      channels.some((channel) => !this.allows(brands, channel.customerId, need))
    ) {
      throw new BrandAccessException();
    }
  }

  // read: see the posts; write: change or delete them, a draft with the
  // draft level and any other post with the publish level
  async checkPosts(
    actor: BrandActor,
    posts: { ids?: string[]; groups?: string[] },
    need: 'read' | 'write' | 'publish'
  ) {
    const brands = await this.brands(actor);
    if (!brands) {
      return;
    }

    const found = await this._customerAccessRepository.postsCustomers(
      actor.org.id,
      {
        ids: [...new Set((posts.ids || []).filter(Boolean))],
        groups: [...new Set((posts.groups || []).filter(Boolean))],
      }
    );
    if (
      found.some(
        (post) =>
          !this.allows(
            brands,
            post.integration?.customerId,
            need === 'write'
              ? post.state === 'DRAFT'
                ? 'draft'
                : 'publish'
              : need
          )
      )
    ) {
      throw new BrandAccessException();
    }
  }

  // For what can't be limited to customers (creating one, the agent)
  async checkNotLimited(actor: BrandActor) {
    if (await this.brands(actor)) {
      throw new BrandAccessException();
    }
  }

  // Team settings

  // the rows of each member, empty for every customer
  async teamBrands(orgId: string, userIds: string[]) {
    const rows = userIds.length
      ? await this._customerAccessRepository.getAccessOfMembers(orgId, userIds)
      : [];
    const byUser = new Map<string, BrandAccess[]>();
    for (const row of rows) {
      byUser.set(row.userId, [
        ...(byUser.get(row.userId) || []),
        { customerId: row.customerId, level: row.level },
      ]);
    }
    return byUser;
  }

  async memberBrands(orgId: string, userId: string): Promise<BrandAccess[]> {
    return this._customerAccessRepository.getAccess(orgId, userId);
  }

  // One row per customer of the organization; another customer is a 400, or
  // left out when not strict (an invitation used after a customer was deleted)
  async validBrands(orgId: string, brands: BrandAccess[] = [], strict = true) {
    const unique = [
      ...new Map(brands.map((brand) => [brand.customerId, brand])).values(),
    ];
    if (!unique.length) {
      return [];
    }

    const existing = new Set(
      (
        await this._customerAccessRepository.existingCustomers(
          orgId,
          unique.map((brand) => brand.customerId)
        )
      ).map((customer) => customer.id)
    );
    if (strict && unique.some((brand) => !existing.has(brand.customerId))) {
      throw new HttpException('Customer not found', HttpStatus.BAD_REQUEST);
    }

    return unique
      .filter((brand) => existing.has(brand.customerId))
      .map((brand) => ({
      customerId: brand.customerId,
      level: brand.level,
    }));
  }

  // empty: every customer
  async setMemberBrands(orgId: string, userId: string, brands: BrandAccess[]) {
    if (!(await this._customerAccessRepository.isMember(orgId, userId))) {
      throw new HttpException(
        'User is not part of this organization',
        HttpStatus.NOT_FOUND
      );
    }

    const valid = await this.validBrands(orgId, brands);
    await this._customerAccessRepository.setAccess(orgId, userId, valid);
    return { brands: valid };
  }

  // The customers given by an invitation, once it is used. Never fails the
  // join: without them the member sees every customer, as before.
  async applyInvitationBrands(orgId: string, userId: string, brands: unknown) {
    try {
      const list = (Array.isArray(brands) ? brands : []).filter(
        (brand): brand is BrandAccess =>
          typeof brand?.customerId === 'string' &&
          (brand?.level === 'publish' || brand?.level === 'draft')
      );
      const valid = await this.validBrands(orgId, list, false);
      if (valid.length) {
        await this._customerAccessRepository.setAccess(orgId, userId, valid);
      }
    } catch (err) {
      console.error('Could not give the brands of the invitation:', err);
    }
  }

  // a member who leaves keeps no row
  removeMember(orgId: string, userId: string) {
    return this._customerAccessRepository.removeAccess(orgId, userId);
  }
}
