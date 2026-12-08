import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Param,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { generationError } from '@gitroom/nestjs-libraries/openai/generation.error';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { Organization, User } from '@prisma/client';
import { GetPostsDto } from '@gitroom/nestjs-libraries/dtos/posts/get.posts.dto';
import { GetPostsListDto } from '@gitroom/nestjs-libraries/dtos/posts/get.posts.list.dto';
import { SearchPostsDto } from '@gitroom/nestjs-libraries/dtos/posts/search.posts.dto';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import { ApiTags } from '@nestjs/swagger';
import { GeneratorDto } from '@gitroom/nestjs-libraries/dtos/generator/generator.dto';
import { CreateGeneratedPostsDto } from '@gitroom/nestjs-libraries/dtos/generator/create.generated.posts.dto';
import { AgentGraphService } from '@gitroom/nestjs-libraries/agent/agent.graph.service';
import { Response } from 'express';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { ShortLinkService } from '@gitroom/nestjs-libraries/short-linking/short.link.service';
import { CreateTagDto } from '@gitroom/nestjs-libraries/dtos/posts/create.tag.dto';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { PostValidationException } from '@gitroom/backend/api/routes/posts.validation.exception';
import {
  CreatePublicCommentDto,
  ResolveCommentDto,
} from '@gitroom/nestjs-libraries/dtos/comments/add.comment.dto';
import { RealIP } from 'nestjs-real-ip';
import { CustomerAccessService } from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.service';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';

@ApiTags('Posts')
@Controller('/posts')
export class PostsController {
  constructor(
    private _postsService: PostsService,
    private _agentGraphService: AgentGraphService,
    private _shortLinkService: ShortLinkService,
    private _customerAccessService: CustomerAccessService,
    private _integrationService: IntegrationService
  ) {}

  @Get('/:id/statistics')
  async getStatistics(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    await this._customerAccessService.checkPosts(
      { org, user },
      { ids: [id] },
      'read'
    );
    return this._postsService.getStatistics(org.id, id);
  }

  @Get('/:id/missing')
  async getMissingContent(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    await this._customerAccessService.checkPosts(
      { org, user },
      { ids: [id] },
      'read'
    );
    return this._postsService.getMissingContent(org.id, id);
  }

  @Get('/:id/release-url')
  async getReleaseURL(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    await this._customerAccessService.checkPosts(
      { org, user },
      { ids: [id] },
      'read'
    );
    return this._postsService.getReleaseURL(org.id, id);
  }

  @Put('/:id/release-id')
  async updateReleaseId(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body('releaseId') releaseId: string
  ) {
    await this._customerAccessService.checkPosts(
      { org, user },
      { ids: [id] },
      'publish'
    );
    return this._postsService.updateReleaseId(org.id, id, releaseId);
  }

  @Post('/should-shortlink')
  async shouldShortlink(@Body() body: { messages: string[] }) {
    return { ask: this._shortLinkService.askShortLinkedin(body.messages) };
  }

  @Post('/:id/comments')
  async createComment(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: CreatePublicCommentDto,
    @RealIP() ip: string
  ) {
    await this._customerAccessService.checkPosts(
      { org, user },
      { ids: [id] },
      'read'
    );
    return this._postsService.createPublicComment(id, body, user.id, ip);
  }

  @Put('/comments/:commentId/resolve')
  async resolveComment(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('commentId') commentId: string,
    @Body() body: ResolveCommentDto
  ) {
    const postId = await this._postsService.getCommentPostId(
      org.id,
      commentId
    );
    if (postId) {
      await this._customerAccessService.checkPosts(
        { org, user },
        { ids: [postId] },
        'read'
      );
    }
    return this._postsService.resolveComment(org.id, commentId, body.resolved);
  }

  @Get('/tags')
  async getTags(@GetOrgFromRequest() org: Organization) {
    return { tags: await this._postsService.getTags(org.id) };
  }

  @Post('/tags')
  async createTag(
    @GetOrgFromRequest() org: Organization,
    @Body() body: CreateTagDto
  ) {
    return this._postsService.createTag(org.id, body);
  }

  @Put('/tags/:id')
  async editTag(
    @GetOrgFromRequest() org: Organization,
    @Body() body: CreateTagDto,
    @Param('id') id: string
  ) {
    return this._postsService.editTag(id, org.id, body);
  }

  @Delete('/tags/:id')
  async deleteTag(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    return this._postsService.deleteTag(id, org.id);
  }

  @Get('/')
  async getPosts(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Query() query: GetPostsDto
  ) {
    return this._postsService.getPostsMinified(
      org.id,
      query,
      await this._customerAccessService.customersFilter({ org, user })
    );
  }

  // ?integrations=id1,id2: from the posting times of these channels only
  @Get('/find-slot')
  async findSlot(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Query('integrations') integrations?: string
  ) {
    const ids = (integrations || '').split(',').filter(Boolean);
    await this._customerAccessService.checkChannels({ org, user }, ids, 'read');
    return {
      date: await this._postsService.findFreeDateTime(
        org.id,
        ids.length ? ids : undefined
      ),
    };
  }

  @Get('/find-slot/:id')
  async findSlotIntegration(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id?: string
  ) {
    await this._customerAccessService.checkChannels(
      { org, user },
      id ? [id] : [],
      'read'
    );
    return { date: await this._postsService.findFreeDateTime(org.id, id) };
  }

  @Get('/list')
  async getPostsList(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Query() query: GetPostsListDto
  ) {
    return this._postsService.getPostsList(
      org.id,
      query,
      await this._customerAccessService.customersFilter({ org, user })
    );
  }

  @Get('/search')
  async searchPosts(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Query() query: SearchPostsDto
  ) {
    return this._postsService.searchPosts(
      org.id,
      query,
      await this._customerAccessService.customersFilter({ org, user })
    );
  }

  @Get('/old')
  async oldPosts(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Query('date') date: string
  ) {
    return this._postsService.getOldPosts(
      org.id,
      date,
      await this._customerAccessService.customersFilter({ org, user })
    );
  }

  @Get('/group/:group/debug-export')
  async getPostGroupDebugExport(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('group') group: string
  ) {
    if (!user.isSuperAdmin) {
      throw new HttpException('Forbidden', 403);
    }
    return this._postsService.getPostGroupDebugExport(org.id, group);
  }

  @Get('/group/:group')
  async getPostsByGroup(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('group') group: string
  ) {
    await this._customerAccessService.checkPosts(
      { org, user },
      { groups: [group] },
      'read'
    );
    const post = await this._postsService.getPostsByGroup(org.id, group);

    // the other channels of the post, those the member can see
    const visible = await this._customerAccessService.visibleChannels(
      { org, user },
      post.siblings.map((sibling) => sibling.integration)
    );
    return {
      ...post,
      siblings: post.siblings.filter((sibling) =>
        visible.includes(sibling.integration)
      ),
    };
  }

  @Get('/:id')
  async getPost(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    await this._customerAccessService.checkPosts(
      { org, user },
      { ids: [id] },
      'read'
    );
    return this._postsService.getPost(org.id, id);
  }

  @Post('/valid')
  async validatePosts(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() rawBody: any
  ) {
    await this._customerAccessService.checkChannels(
      { org, user },
      (rawBody?.posts || []).map((p: any) => p?.integration?.id),
      'read'
    );
    return this._postsService.validatePosts(org.id, rawBody?.posts || []);
  }

  @Post('/')
  @CheckPolicies([AuthorizationActions.Create, Sections.POSTS_PER_MONTH])
  async createPost(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() rawBody: any
  ) {
    // a member limited to drafts on a customer saves only drafts, and never
    // changes a post that is scheduled or published
    const posts: any[] = Array.isArray(rawBody?.posts) ? rawBody.posts : [];
    await this._customerAccessService.checkChannels(
      { org, user },
      posts.map((p) => p?.integration?.id),
      rawBody?.type === 'draft' ? 'draft' : 'publish'
    );
    await this._customerAccessService.checkPosts(
      { org, user },
      {
        ids: posts.flatMap((p) =>
          (Array.isArray(p?.value) ? p.value : []).map((v: any) => v?.id)
        ),
        groups: posts.map((p) => p?.group),
      },
      'write'
    );

    // Server-side validation — never trust the client to have validated.
    const validation = await this._postsService.validatePosts(
      org.id,
      rawBody?.posts || []
    );

    const fail = (item: (typeof validation)[number], error: string) => {
      throw new PostValidationException({
        provider: item.identifier,
        name: item.name,
        integrationId: item.id,
        error,
      });
    };

    for (const item of validation) {
      if (item.emptyContent) {
        fail(
          item,
          'Your post should have at least one character or one image.'
        );
      }
    }

    if (rawBody?.type !== 'draft') {
      for (const item of validation) {
        if (!item.valid) {
          fail(item, item.settingsError || 'Please fix your settings');
        }
        if (item.errors !== true) {
          fail(item, item.errors as string);
        }
        if (item.tooLong) {
          fail(item, 'post is too long, please fix it');
        }
      }
    }

    const body = await this._postsService.mapTypeToPost(rawBody, org.id);
    return this._postsService.createPost(org.id, body, 'WEB', false, user.id);
  }

  @Post('/generator/draft')
  @CheckPolicies([AuthorizationActions.Create, Sections.POSTS_PER_MONTH])
  async generatePostsDraft(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: CreateGeneratedPostsDto
  ) {
    // drafts on every channel of the organization
    await this._customerAccessService.checkNotLimited({ org, user });
    return this._postsService.generatePostsDraft(org.id, body);
  }

  @Post('/generator')
  @CheckPolicies(
    [AuthorizationActions.Create, Sections.POSTS_PER_MONTH],
    [AuthorizationActions.Create, Sections.AI_CREDITS]
  )
  async generatePosts(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: GeneratorDto,
    @Res({ passthrough: false }) res: Response
  ) {
    // before the stream starts, so a refusal is a normal HTTP error: the
    // voice of the customer, a customer of another organization is a 404
    const voice = body.customerId
      ? await this._integrationService.customerVoice(org.id, body.customerId)
      : null;
    if (body.customerId) {
      await this._customerAccessService.checkCustomer(
        { org, user },
        body.customerId,
        'read'
      );
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    try {
      for await (const event of this._agentGraphService.start(
        org.id,
        body,
        voice
      )) {
        res.write(JSON.stringify(event) + '\n');
      }
    } catch (err) {
      // The stream has already started, so we cannot surface a normal HTTP
      // error here. Emit a final error event on the open stream instead, so the
      // client can stop and show the message rather than hang on a truncated
      // stream. HttpExceptions carry a curated, user-facing message (e.g. the
      // AI safety rejection); anything else gets a generic message.
      // the AI client's refusal once credits are used (a 402) is told as such
      const message =
        err instanceof HttpException
          ? err.message
          : (err as any)?.status === 402
          ? generationError(err).message
          : 'Something went wrong while generating your posts, please try again.';
      res.write(JSON.stringify({ name: 'error', error: true, message }) + '\n');
    }

    res.end();
  }

  @Delete('/:group')
  async deletePost(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('group') group: string
  ) {
    await this._customerAccessService.checkPosts(
      { org, user },
      { groups: [group] },
      'write'
    );
    return this._postsService.deletePost(org.id, group);
  }

  @Put('/:id/date')
  async changeDate(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body('date') date: string,
    // 'update' is the safe default: clients that don't send an action must
    // never requeue (and thereby republish) a post by accident
    @Body('action') action: 'schedule' | 'update' = 'update'
  ) {
    await this._customerAccessService.checkPosts(
      { org, user },
      { ids: [id] },
      action === 'schedule' ? 'publish' : 'write'
    );
    return this._postsService.changeDate(org.id, id, date, action);
  }

  @Post('/separate-posts')
  @CheckPolicies([AuthorizationActions.Create, Sections.AI_CREDITS])
  async separatePosts(
    @GetOrgFromRequest() org: Organization,
    @Body() body: { content: string; len: number }
  ) {
    return this._postsService.separatePosts(body.content, body.len);
  }
}
