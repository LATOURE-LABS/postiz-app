import { createHmac, timingSafeEqual } from 'crypto';

// Billing handled by an external service (checkout, payment provider,
// renewals), set up with three settings:
//
//   EXTERNAL_BILLING_URL           where customers are sent to pay
//   EXTERNAL_BILLING_TOKEN_SECRET  shared secret signing the checkout link
//   EXTERNAL_BILLING_KEY           key the service sends (x-billing-key) to
//                                  set or remove an organization's plan
//
// The app sends the customer to {EXTERNAL_BILLING_URL}/checkout?token=...,
// the token saying which organization and user pay. The service then calls
// PUT / DELETE /public/billing/organizations/:org/plan. The app keeps
// enforcing the plan limits; it never expires a plan by itself.
//
// Token: v1.<base64url(JSON payload)>.<base64url(HMAC-SHA256(secret, "v1.<payload>"))>
// payload: { org, user, email, name?, exp } (exp in unix seconds)

export const EXTERNAL_TOKEN_TTL_SECONDS = 10 * 60;

export const externalBillingUrl = () =>
  (process.env.EXTERNAL_BILLING_URL || '').replace(/\/+$/, '');

export const isExternalBillingEnabled = () =>
  !!externalBillingUrl() && !!process.env.EXTERNAL_BILLING_TOKEN_SECRET;

export const signExternalBillingToken = (
  secret: string,
  identity: { org: string; user: string; email: string; name?: string | null },
  ttlSeconds = EXTERNAL_TOKEN_TTL_SECONDS,
  nowSeconds = Math.floor(Date.now() / 1000)
) => {
  const payload = Buffer.from(
    JSON.stringify({
      org: identity.org,
      user: identity.user,
      email: identity.email,
      ...(identity.name ? { name: identity.name } : {}),
      exp: nowSeconds + ttlSeconds,
    })
  ).toString('base64url');
  const data = `v1.${payload}`;
  return `${data}.${createHmac('sha256', secret).update(data).digest('base64url')}`;
};

// The checkout link of an organization's user, optionally on a given plan
export const externalCheckoutUrl = (
  identity: { org: string; user: string; email: string; name?: string | null },
  plan?: { tier?: string; period?: string }
) => {
  if (!isExternalBillingEnabled()) {
    return null;
  }
  const token = signExternalBillingToken(
    process.env.EXTERNAL_BILLING_TOKEN_SECRET!,
    identity
  );
  const params = new URLSearchParams({ token });
  if (plan?.tier && plan?.period) {
    params.set('plan', plan.tier);
    params.set('period', plan.period);
  }
  return `${externalBillingUrl()}/checkout?${params.toString()}`;
};

// Compares the x-billing-key header with EXTERNAL_BILLING_KEY in constant time
export const isValidExternalBillingKey = (given: unknown) => {
  const expected = process.env.EXTERNAL_BILLING_KEY || '';
  if (!expected || typeof given !== 'string' || !given) {
    return false;
  }
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};
