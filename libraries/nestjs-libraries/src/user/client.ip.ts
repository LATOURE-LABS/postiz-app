import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';

// The address the reverse proxy saw: the first of X-Forwarded-For, which the
// proxy in front of the app has to set itself. Headers like X-Client-IP are
// not read, anybody can send them.
export const clientIp = (req: Request) =>
  String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim() ||
  req.ip ||
  'unknown';

export const ClientIp = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) =>
    clientIp(ctx.switchToHttp().getRequest())
);
