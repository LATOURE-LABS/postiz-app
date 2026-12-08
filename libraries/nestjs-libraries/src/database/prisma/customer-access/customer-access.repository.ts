import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { CustomerAccessLevel } from '@prisma/client';

@Injectable()
export class CustomerAccessRepository {
  constructor(
    private _customerAccess: PrismaRepository<'customerAccess'>,
    private _customers: PrismaRepository<'customer'>,
    private _integration: PrismaRepository<'integration'>,
    private _post: PrismaRepository<'post'>,
    private _userOrg: PrismaRepository<'userOrganization'>,
    private _transaction: PrismaTransaction
  ) {}

  getAccess(orgId: string, userId: string) {
    return this._customerAccess.model.customerAccess.findMany({
      where: {
        organizationId: orgId,
        userId,
      },
      orderBy: {
        createdAt: 'asc',
      },
      select: {
        customerId: true,
        level: true,
      },
    });
  }

  getAccessOfMembers(orgId: string, userIds: string[]) {
    return this._customerAccess.model.customerAccess.findMany({
      where: {
        organizationId: orgId,
        userId: {
          in: userIds,
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
      select: {
        userId: true,
        customerId: true,
        level: true,
      },
    });
  }

  // replaces every row of the member in one transaction
  async setAccess(
    orgId: string,
    userId: string,
    brands: { customerId: string; level: CustomerAccessLevel }[]
  ) {
    await this._transaction.model.$transaction(async (tx) => {
      await tx.customerAccess.deleteMany({
        where: {
          organizationId: orgId,
          userId,
        },
      });
      if (brands.length) {
        await tx.customerAccess.createMany({
          data: brands.map((brand) => ({
            organizationId: orgId,
            userId,
            customerId: brand.customerId,
            level: brand.level,
          })),
          skipDuplicates: true,
        });
      }
    });
  }

  removeAccess(orgId: string, userId: string) {
    return this._customerAccess.model.customerAccess.deleteMany({
      where: {
        organizationId: orgId,
        userId,
      },
    });
  }

  isMember(orgId: string, userId: string) {
    return this._userOrg.model.userOrganization.findFirst({
      where: {
        organizationId: orgId,
        userId,
      },
      select: {
        id: true,
      },
    });
  }

  // the customers among these ids that belong to the organization
  existingCustomers(orgId: string, ids: string[]) {
    return this._customers.model.customer.findMany({
      where: {
        orgId,
        id: {
          in: ids,
        },
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });
  }

  channelsCustomers(orgId: string, ids: string[]) {
    return this._integration.model.integration.findMany({
      where: {
        organizationId: orgId,
        id: {
          in: ids,
        },
      },
      select: {
        id: true,
        customerId: true,
      },
    });
  }

  // the channel of each post, deleted ones included (what a notification
  // about a post was about)
  postsChannels(orgId: string, ids: string[]) {
    if (!ids.length) {
      return Promise.resolve([]);
    }

    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        id: {
          in: ids,
        },
      },
      select: {
        id: true,
        integrationId: true,
      },
    });
  }

  // the posts with these ids or in these groups, with their channel's customer
  postsCustomers(orgId: string, posts: { ids?: string[]; groups?: string[] }) {
    const ids = posts.ids || [];
    const groups = posts.groups || [];
    if (!ids.length && !groups.length) {
      return Promise.resolve([]);
    }

    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        OR: [
          ...(ids.length ? [{ id: { in: ids } }] : []),
          ...(groups.length ? [{ group: { in: groups } }] : []),
        ],
      },
      select: {
        id: true,
        state: true,
        integration: {
          select: {
            id: true,
            customerId: true,
          },
        },
      },
    });
  }
}
