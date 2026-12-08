import { Controller, Get, Param, Query } from '@nestjs/common';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { ApiTags } from '@nestjs/swagger';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { CustomerAccessService } from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.service';
import { DailyStatsService } from '@gitroom/nestjs-libraries/database/prisma/daily-stats/daily-stats.service';
import { DailyStatsDto } from '@gitroom/nestjs-libraries/dtos/analytics/daily.stats.dto';

@ApiTags('Analytics')
@Controller('/analytics')
export class AnalyticsController {
  constructor(
    private _integrationService: IntegrationService,
    private _postsService: PostsService,
    private _customerAccessService: CustomerAccessService,
    private _dailyStatsService: DailyStatsService
  ) {}

  @Get('/:integration')
  async getIntegration(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('integration') integration: string,
    @Query('date') date: string
  ) {
    await this._customerAccessService.checkChannels(
      { org, user },
      [integration],
      'read'
    );
    return this._integrationService.checkAnalytics(org, integration, date);
  }

  @Get('/:integration/posts')
  async getIntegrationPosts(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('integration') integration: string,
    @Query('date') date: string
  ) {
    await this._customerAccessService.checkChannels(
      { org, user },
      [integration],
      'read'
    );
    return this._postsService.getChannelPostsAnalytics(
      org.id,
      integration,
      +date
    );
  }

  // the days saved each night for the channel, between from and to
  @Get('/:integration/daily')
  getDailyStats(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('integration') integration: string,
    @Query() query: DailyStatsDto
  ) {
    return this._dailyStatsService.daily(
      { org, user },
      integration,
      query.from,
      query.to
    );
  }

  // when to publish on the channel, from its audience or its last posts
  @Get('/:integration/best-times')
  async getBestTimes(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('integration') integration: string
  ) {
    await this._customerAccessService.checkChannels(
      { org, user },
      [integration],
      'read'
    );
    return this._postsService.bestTimes(org.id, integration);
  }

  @Get('/post/:postId')
  async getPostAnalytics(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('postId') postId: string,
    @Query('date') date: string
  ) {
    await this._customerAccessService.checkPosts(
      { org, user },
      { ids: [postId] },
      'read'
    );
    return this._postsService.checkPostAnalytics(org.id, postId, +date);
  }
}
