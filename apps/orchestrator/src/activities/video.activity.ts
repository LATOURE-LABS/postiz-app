import { HttpException, Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { VideoDto } from '@gitroom/nestjs-libraries/dtos/videos/video.dto';
import { AiClientService } from '@gitroom/nestjs-libraries/ai/ai.client.service';

@Injectable()
@Activity()
export class VideoActivity {
  constructor(
    private _mediaService: MediaService,
    private _organizationService: OrganizationService,
    private _aiClientService: AiClientService
  ) {}

  @ActivityMethod()
  async generateVideo(organizationId: string, body: VideoDto) {
    // credits are checked against the subscription, so it has to be loaded with the org
    const org = await this._organizationService.getOrgByIdWithSubscription(
      organizationId
    );
    if (!org) {
      throw new Error('Organization not found');
    }

    try {
      // a job: the organization of its AI requests is given here
      return await this._aiClientService.run(organizationId, 'video', () =>
        this._mediaService.generateVideo(org, body)
      );
    } catch (err) {
      // only the message survives the workflow failure, and a SubscriptionException's is not readable
      if (err instanceof HttpException && err.getStatus() === 402) {
        throw new Error('No AI video credits are available on this account.');
      }
      throw err;
    }
  }
}
