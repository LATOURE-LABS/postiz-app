import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { AiClientService } from '@gitroom/nestjs-libraries/ai/ai.client.service';

// Runs after the auth middleware: every AI request made while serving the
// request is counted on the organization of the request (AiClientService),
// whatever library sends it
@Injectable()
export class AiContextMiddleware implements NestMiddleware {
  constructor(private _aiClientService: AiClientService) {}

  use(req: Request, res: Response, next: NextFunction) {
    // @ts-ignore
    const organizationId: string | undefined = req.org?.id;
    if (!organizationId) {
      return next();
    }

    // the route without ids, e.g. "/copilot/agent"
    const feature = (req.baseUrl + req.path)
      .split('/')
      .filter(Boolean)
      .slice(0, 2)
      .join('/');

    return this._aiClientService.run(organizationId, `/${feature}`, () =>
      next()
    );
  }
}
