import {
  computeFeexpaySignature,
  isValidFeexpaySignature,
} from './feexpay.signature';
import {
  FEEXPAY_CHANNELS,
  findFeexpayChannel,
  normalizeFeexpayPhone,
} from './feexpay.channels';
import { normalizeFeexpayStatus } from './feexpay.client';

// Test vector published in the FeexPay documentation (section Webhook,
// "Tester votre implémentation"). It is a documentation value, not a secret.
const DOC = {
  secret: 'fxp_whsec_test_9vQ2kXr7LmN4pT8wZ1yB6cD3fH5jK0sA',
  timestamp: '1762790400',
  deliveryId: '9b2f6c1e-4d7a-4b8e-a1c3-5e6f7a8b9c0d',
  body: '{"reference":"1e636dff-6b81-499e-bf8b-64b4a07a02a8","status":"SUCCESSFUL","amount":250}',
  signature: 'eea4da5dab69a92b2daf07af713c0a474b7bcc1fdaf5b4bea38ff22b63300664',
};

const headers = (signature: string, timestamp = DOC.timestamp) => ({
  'x-feexpay-timestamp': timestamp,
  'x-feexpay-delivery-id': DOC.deliveryId,
  'x-feexpay-signature': signature,
  'x-feexpay-event': 'transaction.successful',
});

describe('FeexPay webhook signature', () => {
  const body = Buffer.from(DOC.body);
  const now = Number(DOC.timestamp);

  it('computes the signature of the documentation example', () => {
    expect(
      computeFeexpaySignature(DOC.secret, DOC.timestamp, DOC.deliveryId, body)
    ).toBe(DOC.signature);
  });

  it('accepts the documented request', () => {
    expect(
      isValidFeexpaySignature(body, headers(`v1=${DOC.signature}`), DOC.secret, now)
    ).toBe(true);
  });

  it('accepts one valid signature among two (secret renewal)', () => {
    expect(
      isValidFeexpaySignature(
        body,
        headers(`v1=${'0'.repeat(64)},v1=${DOC.signature}`),
        DOC.secret,
        now
      )
    ).toBe(true);
  });

  it('refuses a modified body', () => {
    expect(
      isValidFeexpaySignature(
        Buffer.from(DOC.body.replace('250', '25000')),
        headers(`v1=${DOC.signature}`),
        DOC.secret,
        now
      )
    ).toBe(false);
  });

  it('refuses another secret', () => {
    expect(
      isValidFeexpaySignature(body, headers(`v1=${DOC.signature}`), 'fxp_whsec_other', now)
    ).toBe(false);
  });

  it('refuses a request older than 5 minutes', () => {
    expect(
      isValidFeexpaySignature(body, headers(`v1=${DOC.signature}`), DOC.secret, now + 301)
    ).toBe(false);
  });

  it('refuses missing headers', () => {
    expect(isValidFeexpaySignature(body, {}, DOC.secret, now)).toBe(false);
  });
});

describe('FeexPay channels', () => {
  it('has unique ids', () => {
    const ids = FEEXPAY_CHANNELS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('adds the country code to a local number', () => {
    const mtn = findFeexpayChannel('mtn')!;
    expect(normalizeFeexpayPhone(mtn, '01 66 00 00 00')).toBe('2290166000000');
    expect(normalizeFeexpayPhone(mtn, '+229 01 66 00 00 00')).toBe('2290166000000');
    expect(normalizeFeexpayPhone(mtn, '2290166000000')).toBe('2290166000000');
    expect(normalizeFeexpayPhone(mtn, '')).toBe('');
  });

  it('marks the channels that need a one-time code', () => {
    expect(findFeexpayChannel('orange_bf')?.otp).toBe(true);
    expect(findFeexpayChannel('orange_sn')?.otp).toBe(true);
    expect(findFeexpayChannel('mtn')?.otp).toBeFalsy();
  });
});

describe('FeexPay status', () => {
  it('maps the API statuses', () => {
    expect(normalizeFeexpayStatus('SUCCESSFUL')).toBe('SUCCESSFUL');
    expect(normalizeFeexpayStatus('FAILED')).toBe('FAILED');
    expect(normalizeFeexpayStatus('PENDING')).toBe('PENDING');
    expect(normalizeFeexpayStatus('IN PENDING STATE')).toBe('PENDING');
    expect(normalizeFeexpayStatus(undefined)).toBe('PENDING');
  });
});
