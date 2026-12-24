import { HttpException, Injectable, Logger } from '@nestjs/common';
import { toDataURL } from 'qrcode';
import { brandName } from '@gitroom/helpers/utils/brand';
import {
  AdminLogEntry,
  AdminSecurityRepository,
} from '@gitroom/nestjs-libraries/database/prisma/admin-security/admin-security.repository';
import {
  newTotpSecret,
  totpStep,
  totpUrl,
} from '@gitroom/nestjs-libraries/database/prisma/admin-security/totp';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { AttemptsService } from '@gitroom/nestjs-libraries/services/attempts.service';
import {
  AdminAction,
  emailLanguage,
  emailTexts,
  inLanguage,
} from '@gitroom/nestjs-libraries/emails/email.texts';

type Admin = { id: string; email: string };

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (character) => `&#${character.charCodeAt(0)};`
  );

// The second factor of the administrator accounts, and the log of what they do
@Injectable()
export class AdminSecurityService {
  private readonly _logger = new Logger(AdminSecurityService.name);

  constructor(
    private _repository: AdminSecurityRepository,
    private _encryptionService: EncryptionService,
    private _emailService: EmailService,
    private _attemptsService: AttemptsService
  ) {}

  async hasTwoFactor(userId: string) {
    return !!(await this._repository.getTwoFactor(userId))?.confirmedAt;
  }

  // The first sign-in: a new secret to add to an authenticator app. Once a
  // code confirmed it, it is never shown nor replaced again from the app
  async setup(user: Admin) {
    if (await this.hasTwoFactor(user.id)) {
      throw new HttpException('Two-factor is already set up', 400);
    }
    const secret = newTotpSecret();
    await this._repository.savePendingSecret(
      user.id,
      await this._encryptionService.encrypt(secret)
    );
    return {
      secret,
      qr: await toDataURL(totpUrl(secret, user.email, brandName()), {
        margin: 1,
        width: 220,
      }),
    };
  }

  // Throws unless `code` is the current code of the user's app. A code works
  // once, and five tries are allowed per quarter of an hour
  async checkCode(userId: string, code?: string) {
    const attempts = { key: `admin-code:${userId}`, limit: 5, minutes: 15 };
    await this._attemptsService.take([attempts]);

    const saved = await this._repository.getTwoFactor(userId);
    const secret = saved && (await this._encryptionService.decrypt(saved.secret));
    const step = secret ? totpStep(secret, (code || '').trim()) : null;
    if (!saved || step === null) {
      throw new HttpException('Invalid code', 400);
    }
    if (!(await this._repository.useStep(userId, step, saved.secret))) {
      throw new HttpException('Code already used', 400);
    }
    await this._attemptsService.clear([attempts]);
    return saved;
  }

  // The code asked after the password, at each sign-in
  async signIn(user: Admin, code: string | undefined, ip: string) {
    const saved = await this.checkCode(user.id, code);
    if (!saved.confirmedAt) {
      await this._repository.confirm(user.id);
    }
    await this.record({
      userId: user.id,
      email: user.email,
      action: 'sign_in',
      ip,
    });
  }

  // Writes the log, and warns every administrator by e-mail when `alert`
  async record(entry: AdminLogEntry & { action: AdminAction }, alert = true) {
    await this._repository.addLog(entry);
    if (!alert) {
      return;
    }
    try {
      const organization = entry.organizationId
        ? (await this._repository.getOrganizationName(entry.organizationId))
            ?.name || entry.organizationId
        : undefined;
      for (const admin of await this._repository.getAdmins()) {
        const language = emailLanguage(admin.language);
        const texts = emailTexts(language);
        await this._emailService.sendEmail(
          admin.email,
          texts.adminAlertSubject(texts.adminActions[entry.action]),
          inLanguage(
            language,
            texts.adminAlert(
              [
                texts.adminActions[entry.action],
                organization,
                entry.details,
                entry.email,
                entry.ip && `IP ${entry.ip}`,
              ]
                .filter((line): line is string => !!line)
                .map(escapeHtml)
            )
          ),
          'top'
        );
      }
    } catch (err) {
      // the action is done and logged, an e-mail must not make it fail
      this._logger.error('Could not send the administrator alert', err);
    }
  }

  listLog(page: number, limit: number) {
    return this._repository.listLog(
      Math.max(page, 0),
      Math.min(Math.max(limit, 1), 100)
    );
  }
}
