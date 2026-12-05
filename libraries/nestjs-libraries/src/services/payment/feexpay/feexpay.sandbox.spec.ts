import { resolve } from 'path';
import { config } from 'dotenv';
import { randomUUID } from 'crypto';
import { FeexpayClient, normalizeFeexpayStatus } from './feexpay.client';

// Calls the real FeexPay sandbox. Skipped unless FEEXPAY_SANDBOX_TEST=1, with
// FEEXPAY_API_URL (sandbox), FEEXPAY_API_KEY and FEEXPAY_SHOP_ID in the
// environment or in the repository's .env (never committed):
//   FEEXPAY_SANDBOX_TEST=1 pnpm jest -c libraries/nestjs-libraries/jest.config.ts feexpay.sandbox
// Sandbox rules (docs.feexpay.me, Sandbox): the result depends on the last
// two digits of the number (00 success, 01 failure, 05 pending then success).
config({ path: resolve(__dirname, '../../../../../../.env') });

const enabled =
  process.env.FEEXPAY_SANDBOX_TEST === '1' &&
  (process.env.FEEXPAY_API_URL || '').includes('sandbox');

(enabled ? describe : describe.skip)('FeexPay sandbox', () => {
  const client = new FeexpayClient();
  jest.setTimeout(60000);

  it('pays with MTN Bénin (number ending in 00)', async () => {
    const response = await client.requestToPay(
      'mtn',
      { amount: 100, phoneNumber: '22997000000', description: 'Tamtam test' },
      randomUUID()
    );
    expect(response.reference).toBeTruthy();
    expect(normalizeFeexpayStatus(response.status)).toBe('SUCCESSFUL');

    const status = await client.getStatus(response.reference!);
    expect(normalizeFeexpayStatus(status.status)).toBe('SUCCESSFUL');
    expect(Number(status.amount)).toBe(100);
  });

  it('fails with MTN Bénin (number ending in 01)', async () => {
    const response = await client.requestToPay(
      'mtn',
      { amount: 100, phoneNumber: '22997000001' },
      randomUUID()
    );
    const status = await client.getStatus(response.reference!);
    expect(normalizeFeexpayStatus(status.status)).toBe('FAILED');
  });

  // The docs (section Idempotence) replay the first answer for the same
  // Idempotency-Key, but the sandbox ignores the header: on 2026-12-05 every
  // call created a new transaction, without idempotency_code. Nothing here
  // relies on it (a request is never re-sent by itself); this only checks
  // the header is accepted.
  it('accepts the Idempotency-Key header', async () => {
    const response = await client.requestToPay(
      'mtn',
      { amount: 100, phoneNumber: '22997000000' },
      randomUUID()
    );
    expect(normalizeFeexpayStatus(response.status)).toBe('SUCCESSFUL');
  });

  it('keeps callback_info on the transaction', async () => {
    const response = await client.requestToPay(
      'moov',
      {
        amount: 100,
        phoneNumber: '2290197000000',
        callback_info: { paymentId: 'test-payment', organizationId: 'test-org' },
      },
      randomUUID()
    );
    const status = await client.getStatus(response.reference!);
    expect(status.callback_info).toEqual({
      paymentId: 'test-payment',
      organizationId: 'test-org',
    });
  });

  it('opens a card payment page', async () => {
    const response = await client.initCard(
      {
        amount: 4900,
        currency: 'XOF',
        first_name: 'Awa',
        last_name: 'Kone',
        email: 'awa@example.com',
        phoneNumber: '+22997123456',
        city: 'Cotonou',
        zip: '00000',
        country: 'BJ',
        description: 'Tamtam Solo mensuel',
        return_url: 'https://example.com/billing/pay/test',
        cancel_url: 'https://example.com/billing/pay/test',
      },
      randomUUID()
    );
    expect(response.reference).toBeTruthy();
    expect(response.payment_url).toMatch(/^https:\/\//);
    expect(normalizeFeexpayStatus(response.status)).toBe('PENDING');
  });
});
