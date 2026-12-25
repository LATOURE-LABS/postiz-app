// The administrator accounts (back office), managed from the server only:
// no screen or route of the app can create one.
//
//   node scripts/admin-account.mjs list
//   node scripts/admin-account.mjs create <email> [name]   new account, prints
//                                  a link (20 minutes) to choose its password
//   node scripts/admin-account.mjs link <email>            a new link
//   node scripts/admin-account.mjs reset-code <email>      lost phone: the
//                                  authenticator app is set up again
//   node scripts/admin-account.mjs demote <email>          back to a normal
//                                  account, which keeps its organizations
//
// An administrator account has no organization. Its e-mail address must not
// be the one of another account.
process.env.TZ = 'UTC';

import { PrismaClient } from '@prisma/client';
import dayjs from 'dayjs';
import jwt from 'jsonwebtoken';

const [command, rawEmail, ...name] = process.argv.slice(2);
const email = (rawEmail || '').trim().toLowerCase();
const prisma = new PrismaClient();

const fail = (message) => {
  throw new Error(message);
};

const passwordLink = (id) =>
  `${(process.env.ADMIN_URL || process.env.FRONTEND_URL).replace(
    /\/+$/,
    ''
  )}/auth/forgot/${jwt.sign(
    { id, expires: dayjs().add(20, 'minutes').format('YYYY-MM-DD HH:mm:ss') },
    process.env.JWT_SECRET
  )}`;

const accounts = () =>
  prisma.user.findMany({
    where: { email: { equals: email, mode: 'insensitive' }, deletedAt: null },
  });

const admin = async () =>
  (await accounts()).find((user) => user.isSuperAdmin) ||
  fail(`${email} is not an administrator account`);

const commands = {
  async list() {
    const admins = await prisma.user.findMany({
      where: { isSuperAdmin: true, deletedAt: null },
      select: {
        id: true,
        email: true,
        password: true,
        organizations: { select: { organization: { select: { name: true } } } },
      },
    });
    const ready = await prisma.adminTwoFactor.findMany({
      where: { confirmedAt: { not: null } },
    });
    for (const user of admins) {
      const orgs = user.organizations.map((o) => o.organization.name);
      console.log(
        [
          user.email,
          user.password ? 'password set' : 'no password yet',
          ready.some((row) => row.userId === user.id)
            ? 'authenticator app set'
            : 'no authenticator app yet',
          ...(orgs.length ? [`MEMBER OF: ${orgs.join(', ')}`] : []),
        ].join(' | ')
      );
    }
    console.log(`${admins.length} administrator account(s)`);
  },

  async create() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      fail('A valid e-mail address is required');
    }
    if ((await accounts()).length) {
      fail(`${email} already has an account, use another address`);
    }
    const user = await prisma.user.create({
      data: {
        email,
        name: name.join(' ') || null,
        providerName: 'LOCAL',
        timezone: 0,
        activated: true,
        isSuperAdmin: true,
      },
    });
    console.log(`Created. Choose the password here (20 minutes):`);
    console.log(passwordLink(user.id));
  },

  async link() {
    console.log(passwordLink((await admin()).id));
  },

  async 'reset-code'() {
    const user = await admin();
    // the password changes too: whoever holds the current one could otherwise
    // set up their own authenticator app
    await prisma.$transaction([
      prisma.adminTwoFactor.deleteMany({ where: { userId: user.id } }),
      prisma.user.update({
        where: { id: user.id },
        data: { password: null, passwordChangedAt: new Date() },
      }),
    ]);
    console.log('Reset. Choose a new password here (20 minutes):');
    console.log(passwordLink(user.id));
  },

  async demote() {
    const user = await admin();
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { isSuperAdmin: false },
      }),
      prisma.adminTwoFactor.deleteMany({ where: { userId: user.id } }),
    ]);
    console.log(`${email} is a normal account now`);
  },
};

try {
  const run = Object.hasOwn(commands, command || '') && commands[command];
  await (run || (() => fail(`Commands: ${Object.keys(commands).join(', ')}`)))();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
