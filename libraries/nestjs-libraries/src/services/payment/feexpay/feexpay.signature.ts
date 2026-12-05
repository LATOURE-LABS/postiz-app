import { createHmac, timingSafeEqual } from 'crypto';

// FeexPay webhook signature (https://docs.feexpay.me, section Webhook):
// hex(HMAC_SHA256(secret, "{x-feexpay-timestamp}.{x-feexpay-delivery-id}.{raw body}"))
// sent as `x-feexpay-signature: v1=<hex>[,v1=<hex>]` (two values while the
// secret is being renewed). Requests older than 5 minutes are refused.

export const FEEXPAY_SIGNATURE_TOLERANCE_SECONDS = 300;

const header = (
  headers: Record<string, string | string[] | undefined>,
  name: string
) => {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
};

export const computeFeexpaySignature = (
  secret: string,
  timestamp: string,
  deliveryId: string,
  rawBody: Buffer
) =>
  createHmac('sha256', secret)
    .update(`${timestamp}.${deliveryId}.`)
    .update(rawBody)
    .digest('hex');

export const isValidFeexpaySignature = (
  rawBody: Buffer,
  headers: Record<string, string | string[] | undefined>,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000)
) => {
  const timestamp = header(headers, 'x-feexpay-timestamp');
  const deliveryId = header(headers, 'x-feexpay-delivery-id');
  const signatures = header(headers, 'x-feexpay-signature');
  if (!secret || !timestamp || !deliveryId || !signatures || !rawBody) {
    return false;
  }

  const age = Math.abs(nowSeconds - Number(timestamp));
  if (!Number.isFinite(age) || age > FEEXPAY_SIGNATURE_TOLERANCE_SECONDS) {
    return false;
  }

  const expected = Buffer.from(
    computeFeexpaySignature(secret, timestamp, deliveryId, rawBody)
  );

  return signatures.split(',').some((part) => {
    const [version, value] = part.trim().split('=');
    if (version !== 'v1' || !value || value.length !== expected.length) {
      return false;
    }
    return timingSafeEqual(Buffer.from(value), expected);
  });
};
