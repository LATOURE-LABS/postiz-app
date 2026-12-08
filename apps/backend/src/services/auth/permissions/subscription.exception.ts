import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { AuthorizationActions, Sections, SubscriptionException } from '@gitroom/backend/services/auth/permissions/permission.exception.class';

@Catch(SubscriptionException)
export class SubscriptionExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const status = exception.getStatus();
    const error: { section: Sections; action: AuthorizationActions } =
      exception.getResponse() as any;

    const message = getErrorMessage(error);
    const role = ctx.getRequest()?.org?.users?.[0]?.role;

    response.status(status).json({
      statusCode: status,
      message,
      // lets the frontend show the message in the user's language
      section: error.section,
      url: process.env.FRONTEND_URL + '/billing',
      ...(role
        ? { canManageBillingUi: role === 'SUPERADMIN' || role === 'ADMIN' }
        : {}),
    });
  }
}

const getErrorMessage = (error: {
  section: Sections;
  action: AuthorizationActions;
}) => {
  switch (error.section) {
    case Sections.POSTS_PER_MONTH:
      switch (error.action) {
        default:
          return 'You have reached the maximum number of posts for your subscription. Please upgrade your subscription to add more posts.';
      }
    case Sections.CHANNEL:
      switch (error.action) {
        default:
          return 'You have reached the maximum number of channels for your subscription (one account per network for each brand of your plan). Please upgrade your subscription to add more channels.';
      }
    case Sections.AI:
      switch (error.action) {
        default:
          return 'AI is not included in your plan.';
      }
    case Sections.AI_CREDITS:
      switch (error.action) {
        default:
          return 'You have used all the AI credits of this period. They renew with the next period, or with a bigger plan.';
      }
    case Sections.BRANDS:
      switch (error.action) {
        default:
          return 'You have reached the maximum number of brands for your subscription. Please upgrade your subscription to add more brands.';
      }
    case Sections.WEBHOOKS:
      switch (error.action) {
        default:
          return 'You have reached the maximum number of webhooks for your subscription. Please upgrade your subscription to add more webhooks.';
      }
    case Sections.VIDEOS_PER_MONTH:
      switch (error.action) {
        default:
          return 'You have reached the maximum number of generated videos for your subscription. Please upgrade your subscription to generate more videos.';
      }
    case Sections.TEAM_MEMBERS:
      switch (error.action) {
        default:
          return 'Team members are not included in your subscription. Please upgrade your subscription to invite team members.';
      }
    case Sections.ADMIN:
      switch (error.action) {
        default:
          return 'Only an admin of this organization can do this.';
      }
    case Sections.CLIPPING_MINUTES:
      switch (error.action) {
        default:
          return 'You have used all the clipping minutes of your subscription for this month. Please upgrade your subscription to clip more videos.';
      }
    case Sections.AUTOMATIONS:
      switch (error.action) {
        default:
          return 'Automations are not included in your subscription. Please upgrade your subscription to use automations.';
      }
  }
};
