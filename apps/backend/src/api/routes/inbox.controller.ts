import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import {
  InboxFilter,
  InboxService,
} from '@gitroom/nestjs-libraries/database/prisma/inbox/inbox.service';
import { CustomerAccessService } from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.service';
import {
  InboxHideDto,
  InboxListDto,
  InboxReplyDto,
  InboxScopeDto,
  InboxStatusDto,
} from '@gitroom/nestjs-libraries/dtos/inbox/inbox.dto';

// The comments under the posts of the channels, in one list
@ApiTags('Inbox')
@Controller('/inbox')
export class InboxController {
  constructor(
    private _inboxService: InboxService,
    private _customerAccessService: CustomerAccessService
  ) {}

  // the channels asked for, within the customers the member can see
  private async filter(
    org: Organization,
    user: User,
    query: InboxScopeDto
  ): Promise<InboxFilter> {
    if (query.integrationId) {
      await this._customerAccessService.checkChannels(
        { org, user },
        [query.integrationId],
        'read'
      );
    }
    if (query.customerId) {
      await this._customerAccessService.checkCustomer(
        { org, user },
        query.customerId,
        'read'
      );
    }

    return {
      integrationId: query.integrationId,
      customerId: query.customerId,
      customers: await this._customerAccessService.customersFilter({
        org,
        user,
      }),
    };
  }

  @Get('/')
  async list(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Query() query: InboxListDto
  ) {
    return this._inboxService.list(
      org.id,
      await this.filter(org, user, query),
      query.status,
      query.cursor
    );
  }

  // from the comments last read, never from the networks
  @Get('/count')
  async count(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Query() query: InboxScopeDto
  ) {
    return this._inboxService.count(
      org.id,
      await this.filter(org, user, query)
    );
  }

  @Post('/read-all')
  async readAll(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: InboxScopeDto
  ) {
    return this._inboxService.readAll(
      org.id,
      await this.filter(org, user, body)
    );
  }

  // a public answer of the channel
  @Post('/:id/reply')
  async reply(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: InboxReplyDto
  ) {
    await this._customerAccessService.checkChannels(
      { org, user },
      [this._inboxService.parseId(id).integrationId],
      'publish'
    );
    return this._inboxService.reply(org.id, id, body.text);
  }

  @Post('/:id/status')
  async status(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: InboxStatusDto
  ) {
    await this._customerAccessService.checkChannels(
      { org, user },
      [this._inboxService.parseId(id).integrationId],
      'read'
    );
    return this._inboxService.setStatus(org.id, id, body.status);
  }

  @Post('/:id/hide')
  async hide(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: InboxHideDto
  ) {
    await this._customerAccessService.checkChannels(
      { org, user },
      [this._inboxService.parseId(id).integrationId],
      'publish'
    );
    return this._inboxService.hide(org.id, id, body.hidden);
  }
}
