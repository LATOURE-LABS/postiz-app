import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

// The 6 digit codes of an authenticator app: RFC 6238 with the parameters
// every app supports (SHA-1, 30 seconds, 6 digits).
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const stepSeconds = 30;

export const newTotpSecret = () => toBase32(randomBytes(20));

export const toBase32 = (data: Buffer) => {
  let bits = '';
  for (const byte of data) {
    bits += byte.toString(2).padStart(8, '0');
  }
  return (bits.match(/.{1,5}/g) || [])
    .map((group) => alphabet[parseInt(group.padEnd(5, '0'), 2)])
    .join('');
};

const fromBase32 = (secret: string) => {
  const bits = [...secret]
    .map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, '0'))
    .join('');
  return Buffer.from(
    (bits.match(/.{8}/g) || []).map((byte) => parseInt(byte, 2))
  );
};

export const totpCode = (secret: string, step: number) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const offset = hash[hash.length - 1] & 0xf;
  const value = (hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(value).padStart(6, '0');
};

// The time step a code belongs to, one step early or late accepted (the clock
// of the phone), or null for a wrong code
export const totpStep = (secret: string, code: string, now = Date.now()) => {
  if (!/^\d{6}$/.test(code)) {
    return null;
  }
  const current = Math.floor(now / 1000 / stepSeconds);
  return (
    [current, current - 1, current + 1].find((step) =>
      timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code))
    ) ?? null
  );
};

// What the QR code holds
export const totpUrl = (secret: string, account: string, issuer: string) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(
    account
  )}?${new URLSearchParams({ secret, issuer })}`;
