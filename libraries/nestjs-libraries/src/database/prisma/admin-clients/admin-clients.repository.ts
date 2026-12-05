import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

@Injectable()
export class AdminClientsRepository {
  constructor(
    private _organization: PrismaRepository<'organization'>,
    private _integration: PrismaRepository<'integration'>,
    private _subscription: PrismaRepository<'subscription'>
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

  list(search: string | undefined, skip: number, take: number) {
    const where = this.searchWhere(search);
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
