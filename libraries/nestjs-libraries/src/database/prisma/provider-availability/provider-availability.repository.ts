import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';

@Injectable()
export class ProviderAvailabilityRepository {
  constructor(
    private _providerAvailability: PrismaRepository<'providerAvailability'>
  ) {}

  listEnabled() {
    return this._providerAvailability.model.providerAvailability.findMany({
      where: { enabled: true },
      select: { identifier: true },
    });
  }

  setEnabled(identifier: string, enabled: boolean) {
    return this._providerAvailability.model.providerAvailability.upsert({
      where: { identifier },
      create: { identifier, enabled },
      update: { enabled },
      select: { identifier: true, enabled: true },
    });
  }
}
