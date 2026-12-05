import { HttpException } from '@nestjs/common';

// Thin client of the FeexPay API v2 (https://docs.feexpay.me).
//
// FEEXPAY_API_URL  https://api-v2.feexpay.me (live, default) or
//                  https://sandbox-api.feexpay.me (sandbox)
// FEEXPAY_API_KEY  private key (fp_... live, test_key_... sandbox),
//                  dashboard > Développeurs > Clé privée
// FEEXPAY_SHOP_ID  public id of the shop, dashboard > Développeurs > Identifiant

export type FeexpayStatus = 'PENDING' | 'SUCCESSFUL' | 'FAILED';

export interface FeexpayPayinResponse {
  reference?: string;
  status?: string;
  message?: string;
  amount?: number | string;
  payment_url?: string;
  expires_at?: string;
  callback_info?: unknown;
}

export interface FeexpayStatusResponse {
  reference: string;
  status: string;
  amount?: number | string;
  reason?: string;
  callback_info?: unknown;
  date?: string;
}

export const feexpayConfigured = () =>
  !!process.env.FEEXPAY_API_KEY && !!process.env.FEEXPAY_SHOP_ID;

const baseUrl = () =>
  (process.env.FEEXPAY_API_URL || 'https://api-v2.feexpay.me').replace(
    /\/+$/,
    ''
  );

// PENDING, SUCCESSFUL, FAILED; "IN PENDING STATE" and the like are pending
export const normalizeFeexpayStatus = (status?: string): FeexpayStatus => {
  const value = (status || '').toUpperCase();
  if (value === 'SUCCESSFUL' || value === 'SUCCESS') {
    return 'SUCCESSFUL';
  }
  if (value === 'FAILED' || value === 'CANCELLED' || value === 'CANCELED') {
    return 'FAILED';
  }
  return 'PENDING';
};

export class FeexpayClient {
  private async call<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
    idempotencyKey?: string
  ): Promise<T> {
    if (!feexpayConfigured()) {
      throw new HttpException('FeexPay is not configured', 400);
    }

    let response: Response;
    try {
      response = await fetch(`${baseUrl()}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${process.env.FEEXPAY_API_KEY}`,
          'Content-Type': 'application/json',
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(30000),
      });
    } catch (err) {
      // DNS failure, timeout, connection reset: FeexPay could not be reached
      console.error('feexpay_unreachable', {
        path: path.split('/').slice(0, 5).join('/'),
        error: (err as Error)?.message,
      });
      throw new HttpException(
        { message: 'FeexPay is unreachable', code: 'FEEXPAY_UNREACHABLE' },
        502
      );
    }

    const text = await response.text();
    let json: any = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch (err) {
      json = { message: text };
    }

    if (!response.ok) {
      // never echo the request, it carries the customer's number
      const message =
        json?.message || json?.code || `FeexPay error ${response.status}`;
      throw new HttpException(
        { message: String(message), code: json?.code, feexpay: true },
        response.status >= 500 ? 502 : 400
      );
    }

    return json as T;
  }

  // Mobile Money: a payment request pushed to the customer's phone
  requestToPay(
    channel: string,
    body: {
      amount: number;
      phoneNumber: string;
      description?: string;
      first_name?: string;
      last_name?: string;
      email?: string;
      otp?: string;
      callback_info?: Record<string, unknown>;
      return_url?: string;
      cancel_url?: string;
    },
    idempotencyKey: string
  ) {
    return this.call<FeexpayPayinResponse>(
      'POST',
      `/api/transactions/public/requesttopay/${encodeURIComponent(channel)}`,
      { shop: process.env.FEEXPAY_SHOP_ID, ...body },
      idempotencyKey
    );
  }

  // Card: returns the payment_url of FeexPay's hosted checkout
  initCard(
    body: {
      amount: number;
      currency: string;
      first_name: string;
      last_name: string;
      email: string;
      phoneNumber: string;
      city: string;
      zip: string;
      country: string;
      description?: string;
      callback_info?: Record<string, unknown>;
      return_url?: string;
      cancel_url?: string;
    },
    idempotencyKey: string
  ) {
    return this.call<FeexpayPayinResponse>(
      'POST',
      '/api/transactions/public/requesttopay/init',
      {
        shop: process.env.FEEXPAY_SHOP_ID,
        ...body,
        // the API documents the card amount as a string
        amount: String(body.amount),
      },
      idempotencyKey
    );
  }

  getStatus(reference: string) {
    return this.call<FeexpayStatusResponse>(
      'GET',
      `/api/transactions/public/single/status/${encodeURIComponent(reference)}`
    );
  }
}
