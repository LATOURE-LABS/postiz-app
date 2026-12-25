import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';

// The address the reverse proxy saw: the first of X-Forwarded-For, which the
// proxy in front of the app has to set itself. Headers like X-Client-IP are
// not read, anybody can send them.
// On the address of the back office, the access proxy in front says it, once
// its token was checked (adminSiteMiddleware).
export const clientIp = (req: Request & { accessIp?: unknown }) =>
  (typeof req.accessIp === 'string' && req.accessIp) ||
  String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim() ||
  req.ip ||
  'unknown';

export const ClientIp = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) =>
    clientIp(ctx.switchToHttp().getRequest())
);
