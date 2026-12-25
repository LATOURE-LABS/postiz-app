import { adminMayUse } from '@gitroom/helpers/auth/session';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';

// The back office can have an address of its own (ADMIN_URL), on another
// domain than the app. It then only exists there, and that address serves
// nothing else. Without ADMIN_URL both share FRONTEND_URL.
type SiteRequest = { headers: Record<string, string | string[] | undefined> };

const hostname = (host: string) => host.replace(/:\d+$/, '').toLowerCase();

export const adminUrl = () =>
  (process.env.ADMIN_URL || process.env.FRONTEND_URL || '').replace(/\/+$/, '');

// true on the address of the back office, false on the one of the app, and
// undefined when there is only one address
export const adminSite = (req: SiteRequest) =>
  process.env.ADMIN_URL
    ? hostname(String(req.headers.host || '')) ===
      new URL(process.env.ADMIN_URL).hostname
    : undefined;

// An administrator on the address of the app, or a client on the back office
export const isWrongSite = (
  site: boolean | undefined,
  account: { isSuperAdmin?: boolean | null }
) => site !== undefined && site !== !!account.isSuperAdmin;

// Before the session: the sign-in, and the link to choose a password
const signIn = [
  'POST /auth/login',
  'POST /auth/forgot',
  'POST /auth/forgot-return',
];

// What each address serves. Every other route does not exist there
export const siteServes = (site: boolean, method: string, url: string) => {
  const path = url.split('?')[0];
  return site
    ? signIn.includes(`${method.toUpperCase()} ${path}`) ||
        adminMayUse(method, url, true)
    : !/^\/+admin(\/|$)/i.test(path);
};

// The cookies of the app are for its whole domain. The one of the back office
// stays on its host: the rest of that domain has nothing to do with it
export const cookieOptions = (req: SiteRequest) => {
  const site = adminSite(req);
  return {
    domain: site
      ? undefined
      : getCookieUrlFromDomain(process.env.FRONTEND_URL!),
    ...(!process.env.NOT_SECURED
      ? {
          secure: true,
          httpOnly: true,
          sameSite: site ? ('strict' as const) : ('none' as const),
        }
      : {}),
  };
};
