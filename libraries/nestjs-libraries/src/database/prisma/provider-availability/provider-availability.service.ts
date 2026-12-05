import { HttpException, Injectable } from '@nestjs/common';
import { ProviderAvailabilityRepository } from '@gitroom/nestjs-libraries/database/prisma/provider-availability/provider-availability.repository';
import {
  IntegrationManager,
  socialIntegrationList,
} from '@gitroom/nestjs-libraries/integrations/integration.manager';

@Injectable()
export class ProviderAvailabilityService {
  constructor(
    private _providerAvailabilityRepository: ProviderAvailabilityRepository,
    private _integrationManager: IntegrationManager
  ) {}

  // Every provider of the code base, with its state, for /admin/networks
  async list() {
    const enabled = new Set(
      (await this._providerAvailabilityRepository.listEnabled()).map(
        (p) => p.identifier
      )
    );

    return socialIntegrationList.map((p) => ({
      identifier: p.identifier,
      name: p.name,
      enabled: enabled.has(p.identifier),
      hiddenByEnv: this._integrationManager.isHiddenProvider(p.identifier),
    }));
  }

  async setEnabled(identifier: string, enabled: boolean) {
    if (!socialIntegrationList.some((p) => p.identifier === identifier)) {
      throw new HttpException('Unknown provider', 400);
    }

    await this._providerAvailabilityRepository.setEnabled(identifier, enabled);
    return this.list();
  }
}
