import { describe, expect, it, vi } from 'vitest';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { IntegrationRepository } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { TokenCheck } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';

const channel = (id: string, providerIdentifier: string) => ({
  id,
  organizationId: 'org',
  name: `channel ${id}`,
  providerIdentifier,
  token: `token-${id}`,
});

// network answers, by token
const answers: Record<string, TokenCheck | Error> = {
  'token-revoked': 'invalid',
  'token-fine': 'valid',
  'token-unclear': 'unknown',
  'token-crash': new Error('network down'),
  'token-flagged': 'invalid',
};

const setup = () => {
  const checkToken = vi.fn(async (token: string) => {
    const answer = answers[token];
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const repository = {
    tokensToCheck: vi.fn(async () => [
      channel('revoked', 'facebook'),
      channel('fine', 'facebook'),
      channel('unclear', 'linkedin'),
      channel('crash', 'tiktok'),
      channel('flagged', 'instagram'),
      channel('nocheck', 'mastodon'),
    ]),
    // 'flagged' was already flagged by a parallel failure: no second notice
    refreshNeeded: vi.fn(async (_org: string, id: string) => id !== 'flagged'),
  };
  const manager = {
    getSocialIntegration: vi.fn((identifier: string) =>
      identifier === 'mastodon' ? {} : { checkToken }
    ),
  };
  const notifications = { inAppNotification: vi.fn(async () => undefined) };

  const service = new IntegrationService(
    repository as unknown as IntegrationRepository,
    {} as any,
    manager as unknown as IntegrationManager,
    notifications as unknown as NotificationService,
    {} as any,
    {} as any,
    {} as any
  );
  return { service, repository, checkToken, notifications };
};

describe('IntegrationService.checkTokens', () => {
  it('asks the network for each channel whose provider can tell', async () => {
    const { service, checkToken } = setup();
    await service.checkTokens();
    expect(checkToken.mock.calls.map(([token]) => token)).toEqual([
      'token-revoked',
      'token-fine',
      'token-unclear',
      'token-crash',
      'token-flagged',
    ]);
  });

  it('flags only the channels the network says are revoked', async () => {
    const { service, repository } = setup();
    await service.checkTokens();
    expect(repository.refreshNeeded.mock.calls).toEqual([
      ['org', 'revoked'],
      ['org', 'flagged'],
    ]);
  });

  it('notifies once, for the channel it flagged itself', async () => {
    const { service, notifications } = setup();
    await service.checkTokens();
    expect(notifications.inAppNotification).toHaveBeenCalledTimes(1);
    const call = notifications.inAppNotification.mock.calls[0] as unknown[];
    expect(call[0]).toBe('org');
    expect(call[6]).toEqual({
      type: 'channel_refresh_needed',
      params: { network: 'facebook', channelName: 'channel revoked' },
    });
  });
});
