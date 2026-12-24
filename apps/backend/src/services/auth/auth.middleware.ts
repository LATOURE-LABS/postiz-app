import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { adminMayUse, isSessionOver } from '@gitroom/helpers/auth/session';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { User } from '@prisma/client';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';
import { HttpForbiddenException } from '@gitroom/nestjs-libraries/services/exception.filter';
import { MastraService } from '@gitroom/nestjs-libraries/chat/mastra.service';
import { setSentryUserContext } from '@gitroom/nestjs-libraries/sentry/initialize.sentry';

export const removeAuth = (res: Response) => {
  res.cookie('auth', '', {
    domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
    ...(!process.env.NOT_SECURED
      ? {
          secure: true,
          httpOnly: true,
          sameSite: 'none',
        }
      : {}),
    expires: new Date(0),
    maxAge: -1,
  });
  res.header('logout', 'true');
};

// the selected org or impersonated user is gone: refuse the request instead
// of running it elsewhere, and let the app reload without the stale cookie
const refuseStaleSelection = (res: Response, cookie: string) => {
  res.cookie(cookie, '', {
    domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
    ...(!process.env.NOT_SECURED
      ? {
          secure: true,
          httpOnly: true,
          sameSite: 'none',
        }
      : {}),
    expires: new Date(0),
    maxAge: -1,
  });
  res.header('reload', 'true');
  res.status(403).send();
};

const isForeignRequest = (req: Request) => {
  const origin = req.headers.origin;
  return (
    !!origin &&
    !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
    ![process.env.FRONTEND_URL, process.env.MAIN_URL].some(
      (url) => url && new URL(url).origin === origin
    )
  );
};

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(
    private _organizationService: OrganizationService,
    private _userService: UsersService
  ) {}
  async use(req: Request, res: Response, next: NextFunction) {
    const auth = req.headers.auth || req.cookies.auth;
    if (!auth) {
      throw new HttpForbiddenException();
    }
    // the cookie goes along with a form another site posts here
    if (!req.headers.auth && isForeignRequest(req)) {
      res.status(403).json({ message: 'Request from another site' });
      return;
    }
    try {
      // Verify the JWT signature only. Never trust authorization-relevant
      // claims (id, isSuperAdmin, activated) from the token body — always
      // re-resolve the user from the database using the id.
      const payload = AuthService.verifyJWT(auth) as
        | (User & { iat?: number; expires?: string; twoFactor?: boolean })
        | null;
      const orgHeader = req.cookies.showorg || req.headers.showorg;

      if (!payload?.id || typeof payload.id !== 'string') {
        throw new HttpForbiddenException();
      }

      let user = (await this._userService.getUserById(payload.id)) as User | null;

      if (!user) {
        throw new HttpForbiddenException();
      }

      if (!user.activated) {
        throw new HttpForbiddenException();
      }

      // signed in before the password was changed or reset
      if (
        AuthService.signedBefore(
          payload as { iat?: number },
          user.passwordChangedAt
        )
      ) {
        throw new HttpForbiddenException();
      }

      if (isSessionOver(payload, user.isSuperAdmin)) {
        throw new HttpForbiddenException();
      }

      // An administrator account is only for the back office: it never gets an
      // organization, its own or the one of a client
      if (user.isSuperAdmin) {
        const codeChecked = payload.twoFactor === true;
        if (!adminMayUse(req.method, req.originalUrl, codeChecked)) {
          res
            .status(403)
            .json({ message: 'Administrator accounts only use the back office' });
          return;
        }
        delete user.password;
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-expect-error
        req.user = user;
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-expect-error
        req.codeChecked = codeChecked;
        next();
        return;
      }

      delete user.password;
      const organization = (
        await this._organizationService.getOrgsByUserId(user.id)
      ).filter((f) => !f.users[0].disabled);
      const selectedOrg = orgHeader
        ? organization.find((org) => org.id === orgHeader)
        : undefined;

      if (orgHeader && !selectedOrg) {
        refuseStaleSelection(res, 'showorg');
        return;
      }

      const setOrg =
        selectedOrg ||
        organization.find((org) => org.subscription) ||
        organization[0];

      if (!setOrg) {
        throw new HttpForbiddenException();
      }

      if (!setOrg.apiKey) {
        await this._organizationService.updateApiKey(setOrg.id);
      }

      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error
      req.user = user;

      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error
      req.org = setOrg;

      setSentryUserContext({
        userId: user.id,
        email: user.email,
        orgId: setOrg.id,
        paymentId: setOrg.paymentId,
      });
    } catch (err) {
      throw new HttpForbiddenException();
    }
    next();
  }
}
