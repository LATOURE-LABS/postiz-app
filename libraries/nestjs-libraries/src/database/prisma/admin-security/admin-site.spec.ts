import { generateKeyPairSync } from 'node:crypto';
import { sign } from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessTokens } from '@gitroom/helpers/auth/access.token';
import {
  adminSite,
  adminUrl,
  cookieOptions,
  isWrongSite,
  siteServes,
} from '@gitroom/helpers/auth/admin.site';
import { adminSiteMiddleware } from '@gitroom/backend/services/auth/admin.site.middleware';
import { waitForTemporal } from '@gitroom/orchestrator/temporal.ready';
import { clientIp } from '@gitroom/nestjs-libraries/user/client.ip';

const issuer = 'https://team.cloudflareaccess.com';
const audience = 'console-app';
const newKey = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const ours = newKey();
const other = newKey();
const certs = (kid = 'k1', pair = ours) => ({
  ok: true,
  json: async () => ({
    keys: [{ ...pair.publicKey.export({ format: 'jwk' }), kid, alg: 'RS256' }],
  }),
});
const token = (options: object = {}, pair = ours, kid = 'k1') =>
  sign({ email: 'someone@example.org' }, pair.privateKey, {
    algorithm: 'RS256',
    keyid: kid,
    issuer,
    audience,
    expiresIn: 60,
    ...options,
  });

const at = (host: string, headers: Record<string, string> = {}) => ({
  headers: { host, ...headers },
});

beforeEach(() => {
  vi.stubEnv('FRONTEND_URL', 'https://app.example.com');
  vi.stubEnv('ADMIN_URL', 'https://console.example.org');
  vi.stubEnv('NOT_SECURED', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the address of the back office', () => {
  it('changes nothing without ADMIN_URL', () => {
    vi.stubEnv('ADMIN_URL', '');
    expect(adminSite(at('app.example.com'))).toBeUndefined();
    expect(isWrongSite(undefined, { isSuperAdmin: true })).toBe(false);
    expect(adminUrl()).toBe('https://app.example.com');
  });

  it('is recognized by its host, with or without a port', () => {
    expect(adminSite(at('console.example.org'))).toBe(true);
    expect(adminSite(at('Console.Example.org:443'))).toBe(true);
    expect(adminSite(at('app.example.com'))).toBe(false);
    expect(adminSite(at('console.example.org.evil.com'))).toBe(false);
  });

  it('keeps each kind of account on its side', () => {
    expect(isWrongSite(true, { isSuperAdmin: true })).toBe(false);
    expect(isWrongSite(true, { isSuperAdmin: false })).toBe(true);
    expect(isWrongSite(false, { isSuperAdmin: true })).toBe(true);
    expect(isWrongSite(false, { isSuperAdmin: false })).toBe(false);
  });

  it('serves the back office there and nowhere else', () => {
    for (const [method, url] of [
      ['POST', '/auth/login'],
      ['GET', '/user/self'],
      ['GET', '/admin/clients?page=1'],
    ]) {
      expect(siteServes(true, method, url)).toBe(true);
    }
    for (const [method, url] of [
      ['POST', '/auth/register'],
      ['GET', '/auth/oauth/GOOGLE'],
      ['GET', '/posts'],
      ['POST', '/mcp'],
      ['GET', '/public/v1/integrations'],
    ]) {
      expect(siteServes(true, method, url)).toBe(false);
      expect(siteServes(false, method, url)).toBe(true);
    }
    for (const url of ['/admin', '/admin/clients', '/Admin/log', '//admin/log']) {
      expect(siteServes(false, 'GET', url)).toBe(false);
    }
  });

  it('keeps the session cookie on its host', () => {
    expect(cookieOptions(at('console.example.org'))).toEqual({
      domain: undefined,
      secure: true,
      httpOnly: true,
      sameSite: 'strict',
    });
    expect(cookieOptions(at('app.example.com')).domain).toBe('.example.com');
  });
});

describe('the token of the access proxy', () => {
  const tokens = (answer: () => unknown = () => certs(), now?: () => number) => {
    const get = vi.fn(async () => answer());
    return {
      get,
      check: new AccessTokens(issuer, audience, get as any, now),
    };
  };

  it('accepts a token of this application', async () => {
    const { check, get } = tokens();
    expect(await check.isValid(token())).toBe(true);
    expect(await check.isValid(token())).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('refuses the others', async () => {
    const { check } = tokens();
    for (const bad of [
      undefined,
      '',
      'nonsense',
      token({ audience: 'another-app' }),
      token({ issuer: 'https://other.cloudflareaccess.com' }),
      token({ expiresIn: -10 }),
      token({}, other),
      sign({}, 'secret', { issuer, audience, keyid: 'k1' }),
    ]) {
      expect(await check.isValid(bad)).toBe(false);
    }
  });

  it('follows a change of keys, without a request per made up key', async () => {
    let now = 1_000_000_000;
    let answer: unknown = certs();
    const { check, get } = tokens(() => answer, () => now);
    expect(await check.isValid(token())).toBe(true);
    expect(await check.isValid(token({}, other, 'k2'))).toBe(false);
    expect(await check.isValid(token({}, other, 'k3'))).toBe(false);
    expect(get).toHaveBeenCalledTimes(1);

    answer = certs('k2', other);
    now += 31_000;
    expect(await check.isValid(token({}, other, 'k2'))).toBe(true);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('keeps the known keys when the proxy does not answer', async () => {
    let now = 1_000_000_000;
    let answer: unknown = certs();
    const { check } = tokens(() => answer, () => now);
    expect(await check.isValid(token())).toBe(true);
    answer = { ok: false };
    now += 2 * 60 * 60 * 1000;
    expect(await check.isValid(token())).toBe(true);
  });
});

describe('the gate before every route', () => {
  const run = async (
    host: string,
    method: string,
    url: string,
    headers: Record<string, string> = {}
  ) => {
    vi.stubGlobal('fetch', vi.fn(async () => certs()));
    const req: any = { ...at(host, headers), method, originalUrl: url };
    let status = 0;
    const res: any = {
      status: (code: number) => {
        status = code;
        return res;
      },
      json: () => res,
      end: () => res,
    };
    const next = vi.fn();
    await adminSiteMiddleware()(req, res, next);
    return { status: next.mock.calls.length ? 'next' : status, req };
  };
  const withAccess = () => ({ 'cf-access-jwt-assertion': token() });

  beforeEach(() => {
    vi.stubEnv('ADMIN_ACCESS_ISSUER', issuer);
    vi.stubEnv('ADMIN_ACCESS_AUDIENCE', audience);
  });

  it('refuses whoever did not go through the proxy', async () => {
    const site = 'console.example.org';
    expect((await run(site, 'POST', '/auth/login')).status).toBe(403);
    expect((await run(site, 'GET', '/admin-site')).status).toBe(403);
    expect((await run(site, 'POST', '/auth/login', withAccess())).status).toBe('next');
    expect((await run(site, 'GET', '/admin-site', withAccess())).status).toBe(204);
    expect((await run(site, 'GET', '/posts', withAccess())).status).toBe(404);
  });

  it('is closed when only half of the settings are there', async () => {
    vi.stubEnv('ADMIN_ACCESS_AUDIENCE', '');
    expect(
      (await run('console.example.org', 'GET', '/admin-site', withAccess())).status
    ).toBe(403);
  });

  it('refuses the pages of the app on the back office', async () => {
    expect(
      (
        await run('console.example.org', 'GET', '/admin/clients', {
          ...withAccess(),
          origin: 'https://app.example.com',
        })
      ).status
    ).toBe(403);
  });

  it('leaves no back office on the app', async () => {
    const site = 'app.example.com';
    expect((await run(site, 'GET', '/admin/clients', withAccess())).status).toBe(404);
    expect((await run(site, 'GET', '/admin-site', withAccess())).status).toBe('next');
    expect((await run(site, 'GET', '/posts')).status).toBe('next');
  });

  it('believes the proxy about the visitor only after its token', async () => {
    const ip = { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '10.0.0.1' };
    const inside = await run('console.example.org', 'GET', '/user/self', {
      ...withAccess(),
      ...ip,
    });
    expect(clientIp(inside.req)).toBe('203.0.113.7');
    const app = await run('app.example.com', 'GET', '/user/self', ip);
    expect(clientIp(app.req)).toBe('10.0.0.1');
  });
});

describe('the start of the workers', () => {
  it('waits until Temporal answers for the namespace', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const close = vi.fn(async () => undefined);
    const describeNamespace = vi
      .fn()
      .mockRejectedValueOnce(new Error('Namespace default is not found'))
      .mockResolvedValue({});
    const connect = vi
      .fn()
      .mockRejectedValueOnce(new Error('connection refused'))
      .mockResolvedValue({ workflowService: { describeNamespace }, close });
    expect(await waitForTemporal(connect as any, 1)).toBe(3);
    expect(close).toHaveBeenCalledTimes(2);
  });
});
