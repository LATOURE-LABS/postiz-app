import { Body, Controller, HttpException, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
  SubscriptionException,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { OpenaiService } from '@gitroom/nestjs-libraries/openai/openai.service';
import { AiClientService } from '@gitroom/nestjs-libraries/ai/ai.client.service';
import { AiUsageService } from '@gitroom/nestjs-libraries/database/prisma/ai-usage/ai-usage.service';
import { generationError } from '@gitroom/nestjs-libraries/openai/generation.error';
import { AiTextDto } from '@gitroom/nestjs-libraries/dtos/ai/ai.text.dto';

@ApiTags('AI')
@Controller('/ai')
export class AiController {
  constructor(
    private _openaiService: OpenaiService,
    private _aiClientService: AiClientService,
    private _aiUsageService: AiUsageService
  ) {}

  // The writing assistant of the editor (rewrite, shorten, translate...),
  // counted on the AI credits at its real cost like the other AI requests.
  // Answers the text and the credits left after it.
  @Post('/text')
  @CheckPolicies(
    [AuthorizationActions.Create, Sections.AI],
    [AuthorizationActions.Create, Sections.AI_CREDITS]
  )
  async text(
    @GetOrgFromRequest() org: Organization,
    @Body() body: AiTextDto
  ) {
    let text: string | null;
    try {
      text = await this._openaiService.reworkText(body);
    } catch (err) {
      // the credits ran out since the check above
      if ((err as any)?.status === 402) {
        throw new SubscriptionException({
          section: Sections.AI_CREDITS,
          action: AuthorizationActions.Create,
        });
      }
      throw generationError(err);
    }

    if (text === null) {
      throw new HttpException('The AI declined to rework this text.', 422);
    }

    await this._aiClientService.usageRecorded();
    return {
      text,
      credits: await this._aiUsageService.credits(org.id),
    };
  }
}
