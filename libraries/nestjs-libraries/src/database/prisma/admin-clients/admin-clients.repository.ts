import { permanentOrganizations } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/permanent.access';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

@Injectable()
export class AdminClientsRepository {
  constructor(
    private _organization: PrismaRepository<'organization'>,
    private _integration: PrismaRepository<'integration'>,
    private _subscription: PrismaRepository<'subscription'>,
    private _customer: PrismaRepository<'customer'>
  ) {}

  private searchWhere(search?: string): Prisma.OrganizationWhereInput {
    return {
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { id: search },
              { name: { contains: search, mode: 'insensitive' } },
              {
                users: {
                  some: {
                    user: { email: { contains: search, mode: 'insensitive' } },
                  },
                },
              },
            ],
          }
        : {}),
    };
  }

  // the same rules as AdminClientsService.status()
  private statusWhere(status?: string): Prisma.OrganizationWhereInput {
    // the access given on the server is not in the database
    const permanent = permanentOrganizations();
    if (!status || !permanent.length) {
      return this.storedStatusWhere(status);
    }
    return status === 'subscribed'
      ? { OR: [this.storedStatusWhere(status), { id: { in: permanent } }] }
      : { AND: [this.storedStatusWhere(status), { id: { notIn: permanent } }] };
  }

  private storedStatusWhere(status?: string): Prisma.OrganizationWhereInput {
    const now = new Date();
    // a removed plan keeps its row, with `deletedAt` set
    const removedPlan: Prisma.OrganizationWhereInput = {
      subscription: { is: { deletedAt: { not: null } } },
    };
    const neverPlan: Prisma.OrganizationWhereInput = {
      subscription: { is: null },
    };
    const notInTrial: Prisma.OrganizationWhereInput = {
      OR: [{ trialEndsAt: null }, { trialEndsAt: { lte: now } }],
    };
    switch (status) {
      case 'subscribed':
        return { subscription: { is: { deletedAt: null } } };
      case 'trial':
        return {
          AND: [{ OR: [neverPlan, removedPlan] }, { trialEndsAt: { gt: now } }],
        };
      case 'cancelled':
        return { AND: [removedPlan, notInTrial] };
      case 'trial_ended':
        return { AND: [neverPlan, { trialEndsAt: { lte: now } }] };
      case 'free':
        return { AND: [neverPlan, { trialEndsAt: null }] };
      default:
        return {};
    }
  }

  list(
    search: string | undefined,
    skip: number,
    take: number,
    status?: string
  ) {
    const where: Prisma.OrganizationWhereInput = {
      AND: [this.searchWhere(search), this.statusWhere(status)],
    };
    return Promise.all([
      this._organization.model.organization.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        select: {
          id: true,
          name: true,
          createdAt: true,
          trialEndsAt: true,
          subscription: {
            select: {
              subscriptionTier: true,
              period: true,
              provider: true,
              createdAt: true,
              cancelAt: true,
              isLifetime: true,
              deletedAt: true,
            },
          },
          users: {
            where: { role: 'SUPERADMIN' },
            take: 1,
            select: { user: { select: { email: true } } },
          },
          _count: { select: { users: true } },
        },
      }),
      this._organization.model.organization.count({ where }),
    ]);
  }

  // one organization in full: plan, members, customers and channels
  getClient(organizationId: string) {
    return Promise.all([
      this._organization.model.organization.findFirst({
        where: { id: organizationId, deletedAt: null },
        select: {
          id: true,
          name: true,
          createdAt: true,
          trialEndsAt: true,
          subscription: {
            select: {
              subscriptionTier: true,
              period: true,
              provider: true,
              createdAt: true,
              cancelAt: true,
              deletedAt: true,
              isLifetime: true,
              totalChannels: true,
            },
          },
          users: {
            orderBy: { createdAt: 'asc' },
            select: {
              role: true,
              disabled: true,
              user: {
                select: { id: true, name: true, lastName: true, email: true },
              },
            },
          },
          _count: { select: { users: true } },
        },
      }),
      this._customer.model.customer.findMany({
        where: { orgId: organizationId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true },
      }),
      this._integration.model.integration.findMany({
        where: { organizationId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          name: true,
          customName: true,
          providerIdentifier: true,
          customerId: true,
          disabled: true,
          refreshNeeded: true,
          inBetweenSteps: true,
        },
      }),
    ]);
  }

  // the active channels of these organizations, for their channel and brand counts
  activeChannels(organizationIds: string[]) {
    return this._integration.model.integration.findMany({
      where: {
        organizationId: { in: organizationIds },
        deletedAt: null,
        disabled: false,
      },
      select: { organizationId: true, customerId: true },
    });
  }

  getTrialEnd(organizationId: string) {
    return this._organization.model.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
      select: { id: true, trialEndsAt: true },
    });
  }

  setTrialEnd(organizationId: string, trialEndsAt: Date) {
    return this._organization.model.organization.update({
      where: { id: organizationId },
      data: { trialEndsAt },
      select: { id: true, trialEndsAt: true },
    });
  }

  countOrganizations(where: Prisma.OrganizationWhereInput) {
    return this._organization.model.organization.count({
      where: { deletedAt: null, ...where },
    });
  }

  subscriptionsPerTier() {
    return this._subscription.model.subscription.groupBy({
      by: ['subscriptionTier'],
      where: { deletedAt: null, organization: { deletedAt: null } },
      _count: { _all: true },
    });
  }

  signupsSince(from: Date) {
    return this._organization.model.organization.findMany({
      where: { deletedAt: null, createdAt: { gte: from } },
      select: { createdAt: true },
    });
  }
}
