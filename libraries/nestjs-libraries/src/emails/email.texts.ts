// The languages e-mails are written in. A user's language comes from the
// account (User.language), else the instance default (DEFAULT_LANGUAGE),
// else English.
export const emailLanguages = ['en', 'fr'] as const;
export type EmailLanguage = (typeof emailLanguages)[number];

const supported = (language?: string | null): EmailLanguage | undefined => {
  const short = (language || '').trim().toLowerCase().split(/[-_]/)[0];
  return (emailLanguages as readonly string[]).includes(short)
    ? (short as EmailLanguage)
    : undefined;
};

export const emailLanguage = (language?: string | null): EmailLanguage =>
  supported(language) || supported(process.env.DEFAULT_LANGUAGE) || 'en';

// The first supported language of an Accept-Language header, if any
export const languageFromHeader = (header?: string | null) =>
  (header || '')
    .split(',')
    .map((part) => supported(part.split(';')[0]))
    .find(Boolean);

// The content of an e-mail in a language: the lang attribute tells the
// layout (EmailService) which language its own texts are in
export const inLanguage = (language: EmailLanguage, html: string) =>
  `<div lang="${language}">${html}</div>`;

export const languageOfEmail = (html: string) =>
  supported(html.match(/^\s*<div lang="([a-zA-Z_-]+)">/)?.[1]) || 'en';

// What the administrator log records
export type AdminAction =
  | 'sign_in'
  | 'trial_extended'
  | 'plan_given'
  | 'plan_removed'
  | 'network_changed'
  | 'ai_changed';

const texts = {
  en: {
    adminActions: {
      sign_in: 'Sign-in to the back office',
      trial_extended: 'Trial extended',
      plan_given: 'Plan given by hand',
      plan_removed: 'Plan removed',
      network_changed: 'Network opened or closed',
      ai_changed: 'AI settings changed',
    } as Record<AdminAction, string>,
    adminAlertSubject: (action: string) => `Security: ${action}`,
    adminAlert: (lines: string[]) =>
      `${lines.join('<br />')}<br /><br />If it was not you, change the password of this account now.`,
    activateSubject: () => 'Activate your account',
    activate: (url: string) =>
      `Click <a href="${url}">here</a> to activate your account`,
    resetSubject: () => 'Reset your password',
    reset: (url: string) =>
      `You have requested to reset your password. <br />Click <a href="${url}">here</a> to reset your password<br />The link will expire in 20 minutes`,
    invitationSubject: (inviter: string, org: string) =>
      `${inviter} invited you to join "${org}"`,
    invitation: (inviter: string, org: string, url: string) =>
      `${inviter} has invited you to join the "${org}" team.<br /><a href="${url}">Accept the invitation</a> to get started.<br />The link will expire in 2 days.`,
    preferences: (url: string) =>
      `You can change your notification preferences in your <a href="${url}">account settings.</a>`,
    couldNotPost: (provider: string, name: string) =>
      `We couldn't post to ${provider} for ${name}`,
    reconnect: (provider: string, name: string) =>
      `We couldn't post to ${provider} for ${name} because you need to reconnect it. Please enable it and try again.`,
    disabled: (provider: string, name: string) =>
      `We couldn't post to ${provider} for ${name} because it's disabled. Please enable it and try again.`,
    unconfirmedSubject: (provider: string) =>
      `We couldn't confirm your post on ${provider}`,
    unconfirmed: (provider: string, name: string) =>
      `Your post was sent to ${provider}, but we couldn't confirm it was published. Please check your ${name} account before posting again to avoid duplicates.`,
    errorSubject: (comments: boolean, provider: string, name: string) =>
      `Error posting ${comments ? 'comments ' : ''}on ${provider} for ${name}`,
    error: (comments: boolean, provider: string, detail: string) =>
      `An error occurred while posting ${comments ? 'comments ' : ''}on ${provider}${
        detail ? `: ${detail}` : ''
      }`,
  },
  fr: {
    adminActions: {
      sign_in: 'Connexion au back-office',
      trial_extended: 'Essai prolongé',
      plan_given: 'Offre attribuée à la main',
      plan_removed: 'Offre retirée',
      network_changed: 'Réseau ouvert ou fermé',
      ai_changed: "Réglages de l'IA modifiés",
    } as Record<AdminAction, string>,
    adminAlertSubject: (action: string) => `Sécurité : ${action}`,
    adminAlert: (lines: string[]) =>
      `${lines.join('<br />')}<br /><br />Si ce n'est pas vous, changez tout de suite le mot de passe de ce compte.`,
    activateSubject: () => 'Activez votre compte',
    activate: (url: string) =>
      `Cliquez <a href="${url}">ici</a> pour activer votre compte`,
    resetSubject: () => 'Réinitialisez votre mot de passe',
    reset: (url: string) =>
      `Vous avez demandé à réinitialiser votre mot de passe. <br />Cliquez <a href="${url}">ici</a> pour en choisir un nouveau.<br />Le lien expire dans 20 minutes.`,
    invitationSubject: (inviter: string, org: string) =>
      `${inviter} vous invite à rejoindre « ${org} »`,
    invitation: (inviter: string, org: string, url: string) =>
      `${inviter} vous invite à rejoindre l'équipe « ${org} ».<br /><a href="${url}">Acceptez l'invitation</a> pour commencer.<br />Le lien expire dans 2 jours.`,
    preferences: (url: string) =>
      `Vous pouvez choisir les e-mails que vous recevez dans les <a href="${url}">réglages de votre compte</a>.`,
    couldNotPost: (provider: string, name: string) =>
      `Nous n'avons pas pu publier sur ${provider} pour ${name}`,
    reconnect: (provider: string, name: string) =>
      `Nous n'avons pas pu publier sur ${provider} pour ${name} : le compte doit être reconnecté. Reconnectez-le puis réessayez.`,
    disabled: (provider: string, name: string) =>
      `Nous n'avons pas pu publier sur ${provider} pour ${name} : le compte est désactivé. Activez-le puis réessayez.`,
    unconfirmedSubject: (provider: string) =>
      `Publication non confirmée sur ${provider}`,
    unconfirmed: (provider: string, name: string) =>
      `Votre post a été envoyé à ${provider}, mais nous n'avons pas pu confirmer sa publication. Vérifiez le compte ${name} avant de le publier à nouveau, pour éviter un doublon.`,
    errorSubject: (comments: boolean, provider: string, name: string) =>
      `Échec de la publication ${comments ? 'des commentaires ' : ''}sur ${provider} pour ${name}`,
    error: (comments: boolean, provider: string, detail: string) =>
      `Une erreur s'est produite pendant la publication ${
        comments ? 'des commentaires ' : ''
      }sur ${provider}${detail ? ` : ${detail}` : ''}`,
  },
};

export const emailTexts = (language?: string | null) =>
  texts[emailLanguage(language)];

// The publishing notifications are written in English by the post workflows
// (their texts cannot change while runs are in flight): the e-mail of each
// one is written again in the recipient's language. Other notifications,
// and English, are kept as they are.
const postNotifications: {
  subject: RegExp;
  message: RegExp;
  write: (
    t: (typeof texts)[EmailLanguage],
    subject: RegExpMatchArray,
    message: RegExpMatchArray
  ) => { subject: string; message: string };
}[] = [
  {
    subject: /^We couldn't post to ([\s\S]*) for ([\s\S]*)$/,
    message: /^We couldn't post to ([\s\S]*) for ([\s\S]*) because you need to reconnect it\. Please enable it and try again\.$/,
    write: (t, s, m) => ({
      subject: t.couldNotPost(s[1], s[2]),
      message: t.reconnect(m[1], m[2]),
    }),
  },
  {
    subject: /^We couldn't post to ([\s\S]*) for ([\s\S]*)$/,
    message: /^We couldn't post to ([\s\S]*) for ([\s\S]*) because it's disabled\. Please enable it and try again\.$/,
    write: (t, s, m) => ({
      subject: t.couldNotPost(s[1], s[2]),
      message: t.disabled(m[1], m[2]),
    }),
  },
  {
    subject: /^We couldn't confirm your post on ([\s\S]*)$/,
    message: /^Your post was sent to ([\s\S]*), but we couldn't confirm it was published\. Please check your ([\s\S]*) account before posting again to avoid duplicates\.$/,
    write: (t, s, m) => ({
      subject: t.unconfirmedSubject(s[1]),
      message: t.unconfirmed(m[1], m[2]),
    }),
  },
  {
    subject: /^Error posting (comments )?on (\S*) for ([\s\S]*)$/,
    message: /^An error occurred while posting (comments )?on (\S*?)(?:: ([\s\S]*))?$/,
    write: (t, s, m) => ({
      subject: t.errorSubject(!!s[1], s[2], s[3]),
      message: t.error(!!m[1], m[2], m[3] || ''),
    }),
  },
];

export const localizePostNotification = (
  subject: string,
  message: string,
  language: EmailLanguage
) => {
  if (language === 'en') {
    return undefined;
  }
  for (const notification of postNotifications) {
    const s = subject.match(notification.subject);
    const m = message.match(notification.message);
    if (s && m) {
      return notification.write(texts[language], s, m);
    }
  }
  return undefined;
};
