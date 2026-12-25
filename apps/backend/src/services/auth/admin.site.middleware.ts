import { Logger } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { AccessTokens } from '@gitroom/helpers/auth/access.token';
import { adminSite, siteServes } from '@gitroom/helpers/auth/admin.site';

// For the web server in front: may this visitor load the pages of the back
// office? (only its address answers)
const CHECK = '/admin-site';

// Runs before every route when the back office has its own address
export const adminSiteMiddleware = () => {
  const issuer = process.env.ADMIN_ACCESS_ISSUER?.replace(/\/+$/, '');
  const audience = process.env.ADMIN_ACCESS_AUDIENCE;
  // only one of the two is a mistake: nobody passes, instead of everybody
  const tokens =
    issuer || audience
      ? new AccessTokens(issuer || '', audience || '')
      : undefined;
  if (process.env.ADMIN_URL && !(issuer && audience)) {
    Logger.warn(
      tokens
        ? 'The back office is closed: ADMIN_ACCESS_ISSUER and ADMIN_ACCESS_AUDIENCE go together'
        : 'No access proxy is checked in front of the back office (ADMIN_ACCESS_ISSUER, ADMIN_ACCESS_AUDIENCE)',
      'Back office'
    );
  }

  return async (req: Request, res: Response, next: NextFunction) => {
    const site = adminSite(req);
    if (site === undefined) {
      next();
      return;
    }

    if (site) {
      if (tokens) {
        const token = req.headers['cf-access-jwt-assertion'];
        if (!issuer || !audience || !(await tokens.isValid(token))) {
          res.status(403).json({ message: 'Forbidden' });
          return;
        }
        // now the proxy can be believed about the visitor
        (req as any).accessIp = req.headers['cf-connecting-ip'];
      }
      // no page of another site, the app included, reads or writes here
      const origin = req.headers.origin;
      if (origin && origin !== new URL(process.env.ADMIN_URL!).origin) {
        res.status(403).json({ message: 'Request from another site' });
        return;
      }
      if (req.originalUrl.split('?')[0] === CHECK) {
        res.status(204).end();
        return;
      }
    }

    if (!siteServes(site, req.method, req.originalUrl)) {
      res.status(404).json({
        message: `Cannot ${req.method} ${req.originalUrl}`,
        error: 'Not Found',
        statusCode: 404,
      });
      return;
    }
    next();
  };
};
