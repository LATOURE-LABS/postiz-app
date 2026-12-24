import { describe, expect, it, vi } from 'vitest';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';

vi.mock(
  '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service',
  () => ({ IntegrationService: class {} })
);
vi.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service',
  () => ({ OrganizationService: class {} })
);

describe('SubscriptionService.expirePlans', () => {
  it('removes each ended plan, one failure does not stop the others', async () => {
    const service = new SubscriptionService(
      {
        getEndedPlans: async () => [
          { organizationId: 'a', provider: 'external' },
          { organizationId: 'b', provider: 'external' },
          { organizationId: 'c', provider: 'external' },
        ],
      } as any,
      {} as any,
      {} as any
    );
    const remove = vi
      .spyOn(service, 'deleteSubscriptionByOrgId')
      .mockImplementation(async (id) => {
        if (id === 'a') {
          throw new Error('down');
        }
        return { count: 1 };
      });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await service.expirePlans()).toEqual({ expired: 2 });
    expect(remove.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c']);
  });
});
