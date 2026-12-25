import { createPublicKey, KeyObject } from 'node:crypto';
import { decode, verify } from 'jsonwebtoken';

// The proof that a request went through the access proxy in front of the back
// office (Cloudflare Access): a token signed by the proxy, for this
// application. Without it, whoever finds the address of the server could skip
// the proxy.
const KEYS_FRESH = 60 * 60 * 1000;
const KEYS_RETRY = 30 * 1000;

export class AccessTokens {
  private _keys = new Map<string, KeyObject>();
  private _loadedAt = 0;
  private _triedAt = 0;
  private _loading?: Promise<void>;

  constructor(
    private _issuer: string,
    private _audience: string,
    private _fetch: typeof fetch = fetch,
    private _now = () => Date.now()
  ) {}

  private async load() {
    this._triedAt = this._now();
    try {
      const response = await this._fetch(
        `${this._issuer}/cdn-cgi/access/certs`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (!response.ok) {
        return;
      }
      const { keys } = (await response.json()) as {
        keys: ({ kid: string } & Record<string, string>)[];
      };
      this._keys = new Map(
        keys.map((key) => [
          key.kid,
          createPublicKey({ key, format: 'jwk' } as any),
        ])
      );
      this._loadedAt = this._now();
    } catch (err) {
      // the keys already known stay valid until the proxy changes them
    }
  }

  private async key(kid: string) {
    const old = this._now() - this._loadedAt > KEYS_FRESH;
    const mayTry = this._now() - this._triedAt > KEYS_RETRY;
    // a made up key id must not make the server ask again and again
    if ((old || !this._keys.has(kid)) && (mayTry || this._loading)) {
      this._loading ||= this.load().finally(() => (this._loading = undefined));
      await this._loading;
    }
    return this._keys.get(kid);
  }

  async isValid(token: unknown) {
    if (typeof token !== 'string' || !token) {
      return false;
    }
    try {
      const kid = decode(token, { complete: true })?.header.kid;
      const key = kid && (await this.key(kid));
      if (!key) {
        return false;
      }
      verify(token, key, {
        algorithms: ['RS256'],
        issuer: this._issuer,
        audience: this._audience,
      });
      return true;
    } catch (err) {
      return false;
    }
  }
}
