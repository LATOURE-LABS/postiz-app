import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

export type AdminLogEntry = {
  userId: string;
  email: string;
  action: string;
  organizationId?: string;
  details?: string;
  ip?: string;
};

@Injectable()
export class AdminSecurityRepository {
  constructor(
    private _twoFactor: PrismaRepository<'adminTwoFactor'>,
    private _log: PrismaRepository<'adminLog'>,
    private _user: PrismaRepository<'user'>,
    private _organization: PrismaRepository<'organization'>
  ) {}

  getTwoFactor(userId: string) {
    return this._twoFactor.model.adminTwoFactor.findUnique({
      where: { userId },
    });
  }

  // a secret that was never confirmed is replaced; a confirmed one never is
  async savePendingSecret(userId: string, secret: string) {
    await this._twoFactor.model.adminTwoFactor.deleteMany({
      where: { userId, confirmedAt: null },
    });
    await this._twoFactor.model.adminTwoFactor.create({
      data: { userId, secret },
    });
  }

  // Marks the time step of a code as used, in one statement: of two requests
  // with the same code only one gets true
  async useStep(userId: string, step: number, secret: string) {
    const { count } = await this._twoFactor.model.adminTwoFactor.updateMany({
      where: { userId, secret, lastStep: { lt: step } },
      data: { lastStep: step },
    });
    return count === 1;
  }

  confirm(userId: string) {
    return this._twoFactor.model.adminTwoFactor.updateMany({
      where: { userId, confirmedAt: null },
      data: { confirmedAt: new Date() },
    });
  }

  addLog(entry: AdminLogEntry) {
    return this._log.model.adminLog.create({ data: entry });
  }

  async listLog(page: number, limit: number) {
    const [items, total] = await Promise.all([
      this._log.model.adminLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip: page * limit,
        take: limit,
      }),
      this._log.model.adminLog.count(),
    ]);
    const organizations = await this._organization.model.organization.findMany({
      where: {
        id: { in: items.flatMap((item) => item.organizationId || []) },
      },
      select: { id: true, name: true },
    });
    return {
      total,
      items: items.map((item) => ({
        ...item,
        organization:
          organizations.find((org) => org.id === item.organizationId) || null,
      })),
    };
  }

  getOrganizationName(id: string) {
    return this._organization.model.organization.findUnique({
      where: { id },
      select: { name: true },
    });
  }

  getAdmins() {
    return this._user.model.user.findMany({
      where: { isSuperAdmin: true, deletedAt: null, activated: true },
      select: { email: true, language: true },
    });
  }
}
