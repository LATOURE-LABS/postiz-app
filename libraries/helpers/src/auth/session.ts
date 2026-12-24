// How long a session lasts, from the sign-in
export const SESSION_DAYS = 30;
export const ADMIN_SESSION_HOURS = 12;

const DAY = 24 * 60 * 60 * 1000;

export const sessionDuration = (isSuperAdmin: boolean) =>
  isSuperAdmin ? ADMIN_SESSION_HOURS * 60 * 60 * 1000 : SESSION_DAYS * DAY;

export const sessionExpires = (isSuperAdmin = false) =>
  new Date(Date.now() + sessionDuration(isSuperAdmin));

// `expires` is only in the links to reset a password: they are signed with
// the same key, but they are not sessions
export const isSessionOver = (
  token: { iat?: number; expires?: unknown },
  isSuperAdmin: boolean,
  now = Date.now()
) =>
  token.expires !== undefined ||
  typeof token.iat !== 'number' ||
  now - token.iat * 1000 > sessionDuration(isSuperAdmin);

// An administrator account only reaches the back office: these routes, and
// before the code of the authenticator app only the first list. Every other
// route is refused, a new one included.
const beforeCode = [
  'GET /user/self',
  'POST /user/logout',
  'POST /admin/two-factor/setup',
  'POST /admin/two-factor/verify',
];
const account = ['POST /user/password', 'POST /user/language'];

export const adminMayUse = (
  method: string,
  url: string,
  codeChecked: boolean
) => {
  const path = url.split('?')[0];
  const route = `${method.toUpperCase()} ${path}`;
  return (
    beforeCode.includes(route) ||
    (codeChecked &&
      (account.includes(route) || /^\/(admin|announcements)(\/|$)/.test(path)))
  );
};
