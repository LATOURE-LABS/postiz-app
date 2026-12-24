import { describe, expect, it } from 'vitest';
import { adminMayUse, isSessionOver } from '@gitroom/helpers/auth/session';

const now = 1_800_000_000_000;
const hours = (count: number) => ({ iat: now / 1000 - count * 3600 });

describe('sessions', () => {
  it('lasts 30 days, 12 hours for an administrator', () => {
    expect(isSessionOver(hours(29 * 24), false, now)).toBe(false);
    expect(isSessionOver(hours(31 * 24), false, now)).toBe(true);
    expect(isSessionOver(hours(11), true, now)).toBe(false);
    expect(isSessionOver(hours(13), true, now)).toBe(true);
  });

  it('refuses a password link used as a session, and a token without a date', () => {
    expect(isSessionOver({ ...hours(0), expires: '2099-01-01' }, false, now)).toBe(true);
    expect(isSessionOver({}, false, now)).toBe(true);
  });
});

describe('routes of an administrator account', () => {
  it('opens the back office only after the code', () => {
    expect(adminMayUse('GET', '/admin/clients?page=1', true)).toBe(true);
    expect(adminMayUse('GET', '/admin/clients?page=1', false)).toBe(false);
    expect(adminMayUse('PUT', '/admin/clients/x/plan', false)).toBe(false);
    expect(adminMayUse('POST', '/user/password', false)).toBe(false);
  });

  it('lets the second step of the sign-in through', () => {
    for (const [method, url] of [
      ['GET', '/user/self'],
      ['POST', '/user/logout'],
      ['POST', '/admin/two-factor/setup'],
      ['POST', '/admin/two-factor/verify'],
    ]) {
      expect(adminMayUse(method, url, false)).toBe(true);
    }
  });

  it('never opens the social media side', () => {
    for (const [method, url] of [
      ['GET', '/integrations/list'],
      ['POST', '/posts'],
      ['GET', '/media'],
      ['GET', '/inbox'],
      ['POST', '/user/impersonate'],
      ['POST', '/user/switch'],
      ['POST', '/user/join-org'],
      ['GET', '/user/organizations'],
      ['POST', '/billing/add-subscription'],
      ['GET', '/administrator'],
      ['GET', '/posts?x=/admin/clients'],
    ]) {
      expect(adminMayUse(method, url, true)).toBe(false);
    }
  });
});
