import { Injectable } from '@nestjs/common';
import { Provider, User } from '@prisma/client';
import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import {
  Invitation,
  InvitationRefusal,
  OrganizationService,
} from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { AuthService as AuthChecker } from '@gitroom/helpers/auth/auth.service';
import { AuthProviderManager } from '@gitroom/backend/services/auth/providers/providers.manager';
import dayjs from 'dayjs';
import { ForgotReturnPasswordDto } from '@gitroom/nestjs-libraries/dtos/auth/forgot-return.password.dto';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { NewsletterService } from '@gitroom/nestjs-libraries/newsletter/newsletter.service';
import { AttributionService } from '@gitroom/nestjs-libraries/services/attribution/attribution.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import { TrackService } from '@gitroom/nestjs-libraries/track/track.service';
import { TrackEnum } from '@gitroom/nestjs-libraries/user/track.enum';
import {
  emailLanguage,
  emailTexts,
  inLanguage,
} from '@gitroom/nestjs-libraries/emails/email.texts';
import { adminUrl, isWrongSite } from '@gitroom/helpers/auth/admin.site';

@Injectable()
export class AuthService {
  constructor(
    private _userService: UsersService,
    private _organizationService: OrganizationService,
    private _emailService: EmailService,
    private _providerManager: AuthProviderManager,
    private _attributionService: AttributionService,
    private _trackService: TrackService
  ) {}
  async canRegister(provider: string) {
    if (
      process.env.DISABLE_REGISTRATION !== 'true' ||
      provider === Provider.GENERIC
    ) {
      return true;
    }

    return (await this._organizationService.getCount()) === 0;
  }

  async routeAuth(
    provider: Provider,
    body: CreateOrgUserDto | LoginUserDto,
    ip: string,
    userAgent: string,
    addToOrg?: boolean | Invitation,
    pixel?: ReturnType<TrackService['identify']>,
    // the address the request came to (adminSite)
    site?: boolean
  ): Promise<{
    jwt: string;
    addedOrg: Awaited<ReturnType<OrganizationService['addUserToOrg']>>;
    invitation?: InvitationRefusal;
  }> {
    if (provider === Provider.LOCAL) {
      if (process.env.DISALLOW_PLUS && body.email.includes('+')) {
        throw new Error('Email with plus sign is not allowed');
      }
      if (body instanceof CreateOrgUserDto) {
        body.email = body.email.toLowerCase();
      }
      const user = await this._userService.getUserByEmail(body.email);
      if (body instanceof CreateOrgUserDto) {
        if (user) {
          throw new Error('Email already exists');
        }

        if (!(await this.canRegister(provider))) {
          throw new Error('Registration is disabled');
        }

        const { user: newUser } = await this.createUser(
          body,
          ip,
          userAgent,
          addToOrg
        );

        this._attributionService
          .lead(newUser, body.attribution)
          .catch((err) => {});

        this.trackRegistration(newUser, ip, userAgent, pixel);

        const joined = await this.joinInvitedOrg(newUser.id, addToOrg);

        const obj = { ...joined, jwt: await this.jwt(newUser) };
        await this.sendActivationEmail(newUser, obj.jwt);
        return obj;
      }

      // the same answer for an account of the other address: it does not say
      // that this one is an administrator
      if (
        !user ||
        !AuthChecker.comparePassword(body.password, user.password) ||
        isWrongSite(site, user)
      ) {
        throw new Error('Invalid user name or password');
      }

      // Existing user logging in with a valid team invite: join the inviting
      // org. Done BEFORE the activation gate on purpose, so a not-yet-activated
      // user still gets the membership recorded -- the same model as a brand-new
      // signup via invite, which is also added to the org while still
      // unactivated. Activation remains required to actually use it: the throw
      // below (and the auth middleware) keep an unactivated user out until they
      // verify their email.
      const joined = await this.joinInvitedOrg(
        user.id,
        // an administrator account stays out of the organizations
        user.isSuperAdmin ? false : addToOrg
      );

      if (!user.activated) {
        throw new Error('User is not activated');
      }

      return { ...joined, jwt: await this.jwt(user) };
    }

    const user = await this.loginOrRegisterProvider(
      provider,
      body as CreateOrgUserDto,
      ip,
      userAgent,
      pixel,
      addToOrg
    );
    if (isWrongSite(site, user)) {
      throw new Error('Invalid provider token');
    }

    const joined = await this.joinInvitedOrg(user.id, addToOrg);
    return { ...joined, jwt: await this.jwt(user) };
  }

  // Joins the organization of a team invitation, or says why it cannot
  private async joinInvitedOrg(userId: string, addToOrg?: boolean | Invitation) {
    if (!addToOrg || typeof addToOrg === 'boolean') {
      return { addedOrg: false as const };
    }
    const { addedOrg, reason } =
      await this._organizationService.joinWithInvitation(userId, addToOrg);
    return { addedOrg, ...(reason ? { invitation: reason } : {}) };
  }

  // A new account with its own organization (named after `company`), or,
  // without company, only the account: it joins the organization of its
  // invitation, which must still be valid
  private async createUser(
    body: Omit<CreateOrgUserDto, 'providerToken'> & { providerId?: string },
    ip: string,
    userAgent: string,
    addToOrg?: boolean | Invitation
  ) {
    if (body.company) {
      const create = await this._organizationService.createOrgAndUser(
        body,
        ip,
        userAgent
      );
      return { user: create.users[0].user, organizationId: create.id };
    }

    if (!addToOrg || typeof addToOrg === 'boolean') {
      throw new Error('A company name is required');
    }

    if (await this._organizationService.invitationRefusal(undefined, addToOrg)) {
      throw new Error('This invitation link is not valid anymore');
    }

    return {
      user: await this._organizationService.createUser(body, ip, userAgent),
      organizationId: undefined as string | undefined,
    };
  }

  // The team invitation of a link (the `org` parameter), or why it cannot be
  // read: a token that is not ours, or a link past its time limit
  public readInvitation(token?: string): {
    invite?: Invitation;
    reason?: 'invalid' | 'expired';
  } {
    if (!token) {
      return {};
    }

    try {
      const getOrg: any = AuthChecker.verifyJWT(token);
      if (
        typeof getOrg?.orgId !== 'string' ||
        typeof getOrg?.id !== 'string' ||
        !['USER', 'ADMIN'].includes(getOrg.role) ||
        !getOrg.timeLimit
      ) {
        return { reason: 'invalid' };
      }

      if (dayjs(getOrg.timeLimit).isBefore(dayjs())) {
        return { reason: 'expired' };
      }

      return { invite: getOrg as Invitation };
    } catch (err) {
      return { reason: 'invalid' };
    }
  }

  public getOrgFromCookie(cookie?: string) {
    return this.readInvitation(cookie).invite || false;
  }

  private async loginOrRegisterProvider(
    provider: Provider,
    body: CreateOrgUserDto,
    ip: string,
    userAgent: string,
    pixel?: ReturnType<TrackService['identify']>,
    addToOrg?: boolean | Invitation
  ) {
    const providerInstance = this._providerManager.getProvider(provider);
    const providerToken = await this.loadProviderToken(
      provider,
      body.providerToken
    );
    const providerUser = await providerInstance.getUser(providerToken);

    if (!providerUser) {
      throw new Error('Invalid provider token');
    }

    const user = await this._userService.getUserByProvider(
      providerUser.id,
      provider
    );
    if (user) {
      return user;
    }

    if (!(await this.canRegister(provider))) {
      throw new Error('Registration is disabled');
    }

    const { user: newUser, organizationId } = await this.createUser(
      {
        company: body.company,
        email: providerUser.email,
        password: '',
        provider,
        providerId: providerUser.id,
        datafast_visitor_id: body.datafast_visitor_id,
        language: body.language,
      },
      ip,
      userAgent,
      addToOrg
    );

    this._track('register', providerUser.email, body.datafast_visitor_id).catch(
      (err) => {}
    );

    this._attributionService
      .lead(newUser, body.attribution)
      .catch((err) => {});

    this.trackRegistration(newUser, ip, userAgent, pixel);

    await NewsletterService.register(providerUser.email);

    try {
      // an account that only joins an organization has none of its own
      if (organizationId && providerInstance?.postRegistration) {
        await providerInstance.postRegistration(providerToken, organizationId);
      }
    } catch (err) {
      // Don't fail registration if postRegistration fails
    }

    return newUser;
  }

  private async storeProviderToken(provider: string, token: string) {
    const id = makeSecureId(64);
    await ioRedis.set(`providerToken:${provider}:${id}`, token, 'EX', 3600);
    return id;
  }

  private async loadProviderToken(provider: string, id: string) {
    const token = await ioRedis.get(`providerToken:${provider}:${id}`);
    if (!token) {
      throw new Error('Invalid provider token');
    }

    return token;
  }

  private async _track(
    name: string,
    email: string,
    datafast_visitor_id: string
  ) {
    if (email && datafast_visitor_id && process.env.DATAFAST_API_KEY) {
      try {
        await fetch('https://datafa.st/api/v1/goals', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.DATAFAST_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            datafast_visitor_id: datafast_visitor_id,
            name: name,
            metadata: {
              email,
            },
          }),
        });
      } catch (err) {}
    }
  }

  // The web app's sign-up goes to the ads platforms from here, where the user
  // (and the email every platform matches with) exists, with the event id the
  // browser pixels get in the response
  private trackRegistration(
    user: User,
    ip: string,
    userAgent: string,
    pixel?: ReturnType<TrackService['identify']>
  ) {
    if (!pixel) {
      return;
    }

    this._trackService
      .track({
        eventId: pixel.uniqueId,
        event: TrackEnum.CompleteRegistration,
        ip,
        userAgent,
        user,
        identifiers: pixel.identifiers,
      })
      .catch((err) => {});
  }

  async forgot(email: string, site?: boolean) {
    const user = await this._userService.getUserByEmail(email);
    if (
      !user ||
      user.providerName !== Provider.LOCAL ||
      isWrongSite(site, user)
    ) {
      return false;
    }

    const resetValues = AuthChecker.signJWT({
      id: user.id,
      expires: dayjs().add(20, 'minutes').format('YYYY-MM-DD HH:mm:ss'),
    });

    // in the user's language, else the instance default
    const language = emailLanguage(user.language);
    const texts = emailTexts(language);
    await this._emailService.sendEmailSync(
      user.email,
      texts.resetSubject(),
      inLanguage(
        language,
        texts.reset(
          `${
            user.isSuperAdmin ? adminUrl() : process.env.FRONTEND_URL
          }/auth/forgot/${resetValues}`
        )
      )
    );
  }

  private async sendActivationEmail(user: User, jwt: string) {
    const language = emailLanguage(user.language);
    const texts = emailTexts(language);
    await this._emailService.sendEmailSync(
      user.email,
      texts.activateSubject(),
      inLanguage(
        language,
        texts.activate(`${process.env.FRONTEND_URL}/auth/activate/${jwt}`)
      )
    );
  }

  async forgotReturn(body: ForgotReturnPasswordDto, site?: boolean) {
    const user = AuthChecker.verifyJWT(body.token) as {
      id: string;
      expires: string;
      iat?: number;
    };
    if (typeof user.id !== 'string' || dayjs(user.expires).isBefore(dayjs())) {
      return false;
    }

    // a link sent before the password last changed was already used
    const current = await this._userService.getUserById(user.id);
    if (
      !current ||
      AuthChecker.signedBefore(user, current.passwordChangedAt) ||
      isWrongSite(site, current)
    ) {
      return false;
    }

    return this._userService.updatePassword(user.id, body.password);
  }

  // A new session for a signed-in user, after the password changed
  async sessionJwt(userId: string) {
    const user = await this._userService.getUserById(userId);
    return user ? this.jwt(user) : undefined;
  }

  // The session of an administrator once the code of the app was checked
  adminJwt(userId: string) {
    return AuthChecker.signJWT({ id: userId, twoFactor: true });
  }

  async activate(code: string, tracking: string) {
    const user = AuthChecker.verifyJWT(code) as {
      id: string;
      activated: boolean;
      email: string;
    };
    if (user.id && !user.activated) {
      const getUserAgain = await this._userService.getUserByEmail(user.email);
      if (getUserAgain.activated) {
        return false;
      }
      await this._userService.activateUser(user.id);
      user.activated = true;
      this._track('register', user.email, tracking).catch((err) => {});
      await NewsletterService.register(user.email);
      return this.jwt(user as any);
    }

    return false;
  }

  async resendActivationEmail(email: string) {
    const user = await this._userService.getUserByEmail(email);

    if (!user) {
      throw new Error('User not found');
    }

    if (user.activated) {
      throw new Error('Account is already activated');
    }

    const jwt = await this.jwt(user);

    await this.sendActivationEmail(user, jwt);

    return true;
  }

  oauthLink(provider: string, query?: any) {
    const providerInstance = this._providerManager.getProvider(provider);
    return providerInstance.generateLink(query);
  }

  async checkExists(
    provider: string,
    code: string,
    redirectUri?: string,
    state?: string,
    stateCookie?: string,
    addToOrg?: boolean | { orgId: string; role: 'USER' | 'ADMIN'; id: string },
    site?: boolean
  ) {
    // the mobile app passes redirect_uri and keeps no cookies, the web flow
    // never passes it, so the state nonce is only enforced for the web flow
    if (
      !process.env.NOT_SECURED &&
      !redirectUri &&
      (!state || state !== stateCookie)
    ) {
      throw new Error('Invalid state');
    }

    const providerInstance = this._providerManager.getProvider(provider);
    const token = await providerInstance.getToken(code, redirectUri);
    const user = await providerInstance.getUser(token);
    if (!user) {
      throw new Error('Invalid user');
    }
    const checkExists = await this._userService.getUserByProvider(
      user.id,
      provider as Provider
    );
    if (checkExists && isWrongSite(site, checkExists)) {
      throw new Error('Invalid user');
    }
    if (checkExists) {
      // Existing user signing in via OAuth while holding a valid team invite.
      // This path bypasses routeAuth, so join the inviting org here too (OAuth
      // accounts are always activated, so there is no activation gate to clear).
      const addedOrg =
        addToOrg && typeof addToOrg !== 'boolean' && !checkExists.isSuperAdmin
          ? await this._organizationService.addUserToOrg(
              checkExists.id,
              addToOrg.id,
              addToOrg.orgId,
              addToOrg.role
            )
          : false;
      return { jwt: await this.jwt(checkExists), addedOrg };
    }

    return { token: await this.storeProviderToken(provider, token) };
  }

  private async jwt(user: User) {
    if (user.password) {
      delete user.password;
    }
    return AuthChecker.signJWT(user);
  }
}
