import { describe, expect, it, vi } from 'vitest';
import { OAuthRepository } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.repository';

vi.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({
  PrismaRepository: class {},
}));

const find = (organizations: object[]) =>
  new OAuthRepository(
    {} as any,
    {
      model: {
        oAuthAuthorization: {
          findFirst: async () => ({
            id: 'authorization',
            organizationId: 'org',
            organization: { id: 'org', subscription: null },
            user: { id: 'user', organizations },
          }),
        },
      },
    } as any,
    {} as any
  ).findByAccessToken('token');

describe('token of an authorized application', () => {
  it('opens the organization of an administrator', async () => {
    const found = await find([
      { organizationId: 'org', role: 'ADMIN', disabled: false },
    ]);
    expect(found?.organization.id).toBe('org');
  });

  it.each([
    ['who left the team', []],
    ['who is disabled', [{ organizationId: 'org', role: 'ADMIN', disabled: true }]],
    ['who became a member', [{ organizationId: 'org', role: 'USER', disabled: false }]],
    ['who only manages another one', [{ organizationId: 'other', role: 'SUPERADMIN', disabled: false }]],
  ])('stops with the rights of a person %s', async (_who, organizations) => {
    expect(await find(organizations)).toBeNull();
  });
});
