import { describe, expect, it } from 'vitest';
import {
  newTotpSecret,
  toBase32,
  totpCode,
  totpStep,
  totpUrl,
} from '@gitroom/nestjs-libraries/database/prisma/admin-security/totp';

// the test key of RFC 6238
const secret = toBase32(Buffer.from('12345678901234567890'));

describe('totp', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('gives the code of RFC 6238 at %i s', (seconds, code) => {
    expect(totpCode(secret, Math.floor(seconds / 30))).toBe(code);
    expect(totpStep(secret, code, seconds * 1000)).toBe(
      Math.floor(seconds / 30)
    );
  });

  it('accepts one step early or late, not two', () => {
    const now = 1_800_000_000_000;
    const step = now / 1000 / 30;
    for (const offset of [-1, 0, 1]) {
      expect(totpStep(secret, totpCode(secret, step + offset), now)).toBe(
        step + offset
      );
    }
    expect(totpStep(secret, totpCode(secret, step - 2), now)).toBeNull();
    expect(totpStep(secret, totpCode(secret, step + 2), now)).toBeNull();
  });

  it.each(['', '12345', '1234567', 'abcdef', '１２３４５６'])(
    'refuses %j',
    (code) => {
      expect(totpStep(secret, code)).toBeNull();
    }
  );

  it('makes a 160 bit secret, new each time', () => {
    expect(newTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    expect(newTotpSecret()).not.toBe(newTotpSecret());
  });

  it('writes the address an authenticator app reads', () => {
    expect(totpUrl('ABC', 'me@example.com', 'My app')).toBe(
      'otpauth://totp/My%20app:me%40example.com?secret=ABC&issuer=My+app'
    );
  });
});
