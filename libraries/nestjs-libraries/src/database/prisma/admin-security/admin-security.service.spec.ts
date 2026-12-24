import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminSecurityService } from '@gitroom/nestjs-libraries/database/prisma/admin-security/admin-security.service';
import {
  totpCode,
  toBase32,
} from '@gitroom/nestjs-libraries/database/prisma/admin-security/totp';

vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({
  EmailService: class {},
}));

const secret = toBase32(Buffer.from('12345678901234567890'));
const user = { id: 'admin', email: 'admin@example.com' };
const code = (offset = 0) =>
  totpCode(secret, Math.floor(Date.now() / 30_000) + offset);

const setup = (confirmedAt: Date | null = new Date()) => {
  const row = { userId: user.id, secret: `enc(${secret})`, lastStep: 0, confirmedAt };
  const repository = {
    getTwoFactor: vi.fn(async () => row),
    savePendingSecret: vi.fn(async () => undefined),
    useStep: vi.fn(async (_id: string, step: number) => {
      if (step <= row.lastStep) {
        return false;
      }
      row.lastStep = step;
      return true;
    }),
    confirm: vi.fn(async () => undefined),
    addLog: vi.fn(async () => undefined),
    getAdmins: vi.fn(async () => [{ email: user.email, language: 'fr' }]),
    getOrganizationName: vi.fn(async () => ({ name: '<b>Client</b>' })),
  };
  const email = { sendEmail: vi.fn(async () => undefined) };
  const attempts = {
    take: vi.fn(async () => undefined),
    clear: vi.fn(async () => undefined),
  };
  const encryption = {
    encrypt: vi.fn(async (value: string) => `enc(${value})`),
    decrypt: vi.fn(async (value: string) => value.slice(4, -1)),
  };
  return {
    repository,
    email,
    attempts,
    service: new AdminSecurityService(
      repository as any,
      encryption as any,
      email as any,
      attempts as any
    ),
  };
};

describe('AdminSecurityService', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
  });

  it('accepts a code once', async () => {
    const { service } = setup();
    await service.checkCode(user.id, code());
    await expect(service.checkCode(user.id, code())).rejects.toThrow(
      'Code already used'
    );
    // an earlier code cannot be used after a later one
    await expect(service.checkCode(user.id, code(-1))).rejects.toThrow(
      'Code already used'
    );
  });

  it('refuses a wrong or missing code and keeps the try counted', async () => {
    const { service, attempts, repository } = setup();
    await expect(service.checkCode(user.id, '000000')).rejects.toThrow(
      'Invalid code'
    );
    await expect(service.checkCode(user.id, undefined)).rejects.toThrow(
      'Invalid code'
    );
    expect(attempts.take).toHaveBeenCalledTimes(2);
    expect(attempts.clear).not.toHaveBeenCalled();
    expect(repository.useStep).not.toHaveBeenCalled();
  });

  it('checks nothing once there were too many tries', async () => {
    const { service, attempts, repository } = setup();
    attempts.take.mockRejectedValue(new Error('Too many attempts'));
    await expect(service.checkCode(user.id, code())).rejects.toThrow(
      'Too many attempts'
    );
    expect(repository.getTwoFactor).not.toHaveBeenCalled();
  });

  it('never shows a new secret once the app is confirmed', async () => {
    const { service, repository } = setup();
    await expect(service.setup(user)).rejects.toThrow('already set up');
    expect(repository.savePendingSecret).not.toHaveBeenCalled();
  });

  it('stores the secret encrypted, and confirms it with the first code', async () => {
    const { service, repository } = setup(null);
    const shown = await service.setup(user);
    expect(repository.savePendingSecret).toHaveBeenCalledWith(
      user.id,
      `enc(${shown.secret})`
    );
    expect(shown.qr).toMatch(/^data:image\/png;base64,/);

    await service.signIn(user, code(), '1.2.3.4');
    expect(repository.confirm).toHaveBeenCalledWith(user.id);
    expect(repository.addLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'sign_in', ip: '1.2.3.4' })
    );
  });

  it('warns the administrators, with the names escaped', async () => {
    const { service, email } = setup();
    await service.record({
      userId: user.id,
      email: user.email,
      action: 'plan_given',
      organizationId: 'org',
      details: 'PRO, 3 m',
    });
    const [to, subject, html] = email.sendEmail.mock.calls[0] as any;
    expect(to).toBe(user.email);
    expect(subject).toBe('Sécurité : Offre attribuée à la main');
    expect(html).toContain('PRO, 3 m');
    expect(html).not.toContain('<b>Client');
  });

  it('does not fail the action when the e-mail cannot be sent', async () => {
    const { service, email, repository } = setup();
    vi.spyOn((service as any)._logger, 'error').mockImplementation(() => {});
    email.sendEmail.mockRejectedValue(new Error('down'));
    await service.record({
      userId: user.id,
      email: user.email,
      action: 'plan_removed',
    });
    expect(repository.addLog).toHaveBeenCalled();
  });
});
