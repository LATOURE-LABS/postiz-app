import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { AddTeamMemberDto } from '@gitroom/nestjs-libraries/dtos/settings/add.team.member.dto';
import { AdminAddTeamMemberDto } from '@gitroom/nestjs-libraries/dtos/settings/admin.add.team.member.dto';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import {
  currentTier,
  isInTrial,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/trial';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import dayjs from 'dayjs';
import { brandName } from '@gitroom/helpers/utils/brand';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { Organization, ShortLinkPreference, User } from '@prisma/client';
import { AutopostService } from '@gitroom/nestjs-libraries/database/prisma/autopost/autopost.service';
import { CustomerAccessService } from '@gitroom/nestjs-libraries/database/prisma/customer-access/customer-access.service';
import {
  emailLanguage,
  emailTexts,
  inLanguage,
} from '@gitroom/nestjs-libraries/emails/email.texts';

// Why an invitation cannot be used: the link is unreadable or not for this
// organization, it expired, it was cancelled or already used, the user is
// already a member, or the organization cannot take more members
export type InvitationRefusal =
  | 'invalid'
  | 'expired'
  | 'cancelled'
  | 'used'
  | 'already_member'
  | 'unavailable';

export interface Invitation {
  id: string;
  orgId: string;
  role: 'USER' | 'ADMIN';
  email?: string;
}

@Injectable()
export class OrganizationService {
  constructor(
    private _organizationRepository: OrganizationRepository,
    private _notificationsService: NotificationService,
    private _customerAccessService: CustomerAccessService
  ) {}
  async createOrgAndUser(
    body: Omit<CreateOrgUserDto, 'providerToken'> & { providerId?: string },
    ip: string,
    userAgent: string
  ) {
    return this._organizationRepository.createOrgAndUser(
      body,
      this._notificationsService.hasEmailProvider(),
      ip,
      userAgent
    );
  }

  // a user without organization, joining one with an invitation
  createUser(
    body: Omit<CreateOrgUserDto, 'providerToken'> & { providerId?: string },
    ip: string,
    userAgent: string
  ) {
    return this._organizationRepository.createUser(
      body,
      this._notificationsService.hasEmailProvider(),
      ip,
      userAgent
    );
  }

  async getCount() {
    return this._organizationRepository.getCount();
  }

  async createMaxUser(id: string, name: string, saasName: string, email: string) {
    return this._organizationRepository.createMaxUser(id, name, saasName, email);
  }

  async addUserToOrg(
    userId: string,
    id: string,
    orgId: string,
    role: 'USER' | 'ADMIN'
  ) {
    return (await this.joinWithInvitation(userId, { id, orgId, role }))
      .addedOrg;
  }

  // Invitations stored since they can be listed and cancelled: a link
  // without its row was made before, its signed time limit still applies.
  // `userId` is undefined for an account about to be created.
  async invitationRefusal(
    userId: string | undefined,
    invite: Invitation
  ): Promise<InvitationRefusal | undefined> {
    const invitation = await this._organizationRepository.getInvitation(
      invite.id
    );
    if (invitation && invitation.organizationId !== invite.orgId) {
      return 'invalid';
    }
    if (invitation?.deletedAt) {
      return 'cancelled';
    }
    if (invitation && dayjs(invitation.expiresAt).isBefore(dayjs())) {
      return 'expired';
    }
    if (
      userId &&
      (await this._organizationRepository.isMember(userId, invite.orgId))
    ) {
      return 'already_member';
    }
    if (
      invitation?.acceptedAt ||
      (await this._organizationRepository.isInviteUsed(invite.id))
    ) {
      return 'used';
    }
    if (!(await this._organizationRepository.acceptsMembers(invite.orgId))) {
      return 'unavailable';
    }
    return undefined;
  }

  async joinWithInvitation(userId: string, invite: Invitation) {
    const reason = await this.invitationRefusal(userId, invite);
    if (reason) {
      return { addedOrg: false as const, reason };
    }
    const addedOrg = await this._organizationRepository.addUserToOrg(
      userId,
      invite.id,
      invite.orgId,
      invite.role
    );
    if (!addedOrg) {
      return { addedOrg: false as const, reason: 'unavailable' as const };
    }
    await this._organizationRepository.acceptInvitation(invite.id);
    // the customers the invitation was limited to
    const invitation = await this._organizationRepository.getInvitation(
      invite.id
    );
    if (invitation?.brands) {
      await this._customerAccessService.applyInvitationBrands(
        invite.orgId,
        userId,
        invitation.brands
      );
    }
    await this.notifyMemberJoined(invite.orgId, userId);
    return { addedOrg };
  }

  // an in-app notification for the team, a failure never fails the join
  private async notifyMemberJoined(orgId: string, userId: string) {
    try {
      const member = await this._organizationRepository.getUserName(userId);
      const name = member?.name || member?.email || '';
      await this._notificationsService.inAppNotification(
        orgId,
        `${name} joined the team`,
        `${name} joined the team`,
        false,
        false,
        'info',
        { type: 'team_member_joined', params: { name } }
      );
    } catch (err) {
      console.error('Could not notify the team of a new member:', err);
    }
  }

  // the invitations still waiting, without the addresses already in the team
  async pendingInvitations(orgId: string) {
    const [invitations, team] = await Promise.all([
      this._organizationRepository.pendingInvitations(orgId),
      this._organizationRepository.getTeam(orgId),
    ]);
    const members = new Set(
      (team?.users || []).map((u) => u.user.email.toLowerCase())
    );
    return invitations
      .filter((i) => !i.email || !members.has(i.email.toLowerCase()))
      .map((i) => ({ ...i, email: i.email || '' }));
  }

  async cancelInvitation(orgId: string, id: string) {
    const { count } = await this._organizationRepository.cancelInvitation(
      orgId,
      id
    );
    if (!count) {
      throw new HttpException('Invitation not found', HttpStatus.NOT_FOUND);
    }
    return { success: true };
  }

  updateName(orgId: string, name: string) {
    return this._organizationRepository.updateName(orgId, name);
  }

  getOrgById(id: string) {
    return this._organizationRepository.getOrgById(id);
  }

  getOrgByIdWithSubscription(id: string) {
    return this._organizationRepository.getOrgByIdWithSubscription(id);
  }

  getAccountOverview(orgId: string) {
    return this._organizationRepository.getAccountOverview(orgId);
  }

  getOrgByApiKey(api: string) {
    return this._organizationRepository.getOrgByApiKey(api);
  }

  async canUseSuperAdminApi(orgId: string) {
    const [superAdmin, privilegedOther] = await Promise.all([
      this._organizationRepository.getSuperAdminUser(orgId),
      this._organizationRepository.getPrivilegedNonSuperAdminUser(orgId),
    ]);

    return !!superAdmin && !privilegedOther;
  }

  getUserOrg(id: string) {
    return this._organizationRepository.getUserOrg(id);
  }

  getOrgsByUserId(userId: string) {
    return this._organizationRepository.getOrgsByUserId(userId);
  }

  updateApiKey(orgId: string) {
    return this._organizationRepository.updateApiKey(orgId);
  }

  // the members with their name and the url of their picture
  async getTeam(orgId: string) {
    const team = await this._organizationRepository.getTeam(orgId);
    return (
      team && {
        ...team,
        users: team.users.map(({ user: { picture, ...user }, ...member }) => ({
          ...member,
          user: {
            ...user,
            name: user.name || null,
            picture: picture?.path || null,
          },
        })),
      }
    );
  }

  async setStreak(organizationId: string, type: 'start' | 'end') {
    return this._organizationRepository.setStreak(organizationId, type);
  }

  async getLastPublishDate(organizationId: string) {
    return this._organizationRepository.getLastPublishDate(organizationId);
  }

  getOrgByCustomerId(customerId: string) {
    return this._organizationRepository.getOrgByCustomerId(customerId);
  }

  async inviteTeamMember(org: Organization, user: User, body: AddTeamMemberDto) {
    const expiresAt = dayjs().add(2, 'day');
    const timeLimit = expiresAt.format('YYYY-MM-DD HH:mm:ss');
    const id = makeId(20);
    // a customer of another organization is a 400
    const brands = await this._customerAccessService.validBrands(
      org.id,
      body.brands || []
    );
    // kept to list and cancel it, the link refuses a cancelled one
    await this._organizationRepository.createInvitation({
      id,
      organizationId: org.id,
      email: body.email,
      role: body.role as 'USER' | 'ADMIN',
      expiresAt: expiresAt.toDate(),
      brands,
    });
    // only the invite fields, the body can carry undeclared properties
    const url =
      process.env.FRONTEND_URL +
      `/?org=${AuthService.signJWT({
        email: body.email,
        role: body.role,
        orgId: org.id,
        timeLimit,
        id,
      })}`;
    if (body.sendEmail) {
      const inviter = user.name
        ? `${user.name} (${user.email})`
        : user.email;
      try {
        // in the language of the invited account, else the inviter's
        const invitee =
          await this._organizationRepository.getUserLanguageByEmail(
            body.email
          );
        const language = emailLanguage(
          invitee ? invitee.language : user.language
        );
        const texts = emailTexts(language);
        await this._notificationsService.sendEmail(
          body.email,
          texts.invitationSubject(user.name || user.email, org.name),
          inLanguage(language, texts.invitation(inviter, org.name, url))
        );
      } catch (err) {
        console.error('Could not send the team invitation email:', err);
        return { url, emailFailed: true };
      }
    }
    return { url };
  }

  async addTeamMemberByEmail(org: Organization, body: AdminAddTeamMemberDto) {
    const tier = currentTier(
      // @ts-ignore
      org?.subscription?.subscriptionTier,
      isInTrial(org),
      'ULTIMATE'
    );

    if (!pricing[tier].team_members) {
      throw new HttpException(
        'The organization plan does not include team members',
        400
      );
    }

    const users = await this._organizationRepository.getUsersByEmail(
      body.email
    );
    if (!users.length) {
      throw new HttpException(
        `No ${brandName()} account found for this email`,
        400
      );
    }

    if (users.length > 1) {
      throw new HttpException(
        'Multiple accounts exist for this email (different login providers)',
        400
      );
    }

    const [user] = users;

    const userOrgs = await this._organizationRepository.getOrgsByUserId(
      user.id
    );
    if (userOrgs.some((current) => current.id === org.id)) {
      throw new HttpException(
        'User is already a member of this organization',
        400
      );
    }

    const added = await this._organizationRepository.addUserToOrg(
      user.id,
      makeId(5),
      org.id,
      body.role as 'USER' | 'ADMIN'
    );

    if (!added) {
      throw new HttpException(
        'Could not add the user to the organization',
        400
      );
    }

    return { added: true };
  }

  async updateTeamMemberRole(
    org: Organization,
    userId: string,
    role: 'USER' | 'ADMIN'
  ) {
    // @ts-ignore
    if (org.users[0].role !== 'SUPERADMIN') {
      throw new HttpException(
        'Only the super admin can change team member roles',
        400
      );
    }

    const team = await this._organizationRepository.getTeam(org.id);
    const member = team?.users?.find((u) => u.user.id === userId);
    if (!member) {
      throw new HttpException('User is not part of this organization', 400);
    }

    if (member.role === 'SUPERADMIN') {
      throw new HttpException('The super admin role cannot be changed', 400);
    }

    if (member.role === role) {
      return { role };
    }

    await this._organizationRepository.updateTeamMemberRole(
      org.id,
      userId,
      role
    );

    try {
      await this._notificationsService.sendEmail(
        member.user.email,
        'Your role has been changed',
        `Your role in the organization "${org.name}" has been changed to ${
          role === 'ADMIN' ? 'Admin' : 'User'
        }.`
      );
    } catch (err) {
      console.error('Could not send the role change email:', err);
      return { role, emailFailed: true };
    }

    return { role };
  }

  async deleteTeamMember(org: Organization, userId: string) {
    const userOrgs = await this._organizationRepository.getOrgsByUserId(userId);
    const findOrgToDelete = userOrgs.find((orgUser) => orgUser.id === org.id);
    if (!findOrgToDelete) {
      throw new HttpException(
        'User is not part of this organization',
        HttpStatus.NOT_FOUND
      );
    }

    // @ts-ignore
    const myRole = org.users[0].role;
    const userRole = findOrgToDelete.users[0].role;
    const myLevel = myRole === 'USER' ? 0 : myRole === 'ADMIN' ? 1 : 2;
    const userLevel = userRole === 'USER' ? 0 : userRole === 'ADMIN' ? 1 : 2;

    if (myLevel < userLevel) {
      throw new HttpException(
        'You can only remove members whose role is the same as yours or lower',
        HttpStatus.FORBIDDEN
      );
    }

    const deleted = await this._organizationRepository.deleteTeamMember(
      org.id,
      userId
    );
    await this._customerAccessService.removeMember(org.id, userId);
    return deleted;
  }

  disableOrEnableNonSuperAdminUsers(orgId: string, disable: boolean) {
    return this._organizationRepository.disableOrEnableNonSuperAdminUsers(
      orgId,
      disable
    );
  }

  getShortlinkPreference(orgId: string) {
    return this._organizationRepository.getShortlinkPreference(orgId);
  }

  updateShortlinkPreference(orgId: string, shortlink: ShortLinkPreference) {
    return this._organizationRepository.updateShortlinkPreference(
      orgId,
      shortlink
    );
  }
}
