import { FC } from 'react';
import { legalInfo, LegalLang } from '@gitroom/frontend/components/legal/legal.info';
import { LegalLayout, LegalSection } from '@gitroom/frontend/components/legal/legal.layout';

// The text of the legal pages, in French (reference version) and English

const Mail = () => (
  <a href={`mailto:${legalInfo.email}`} className="underline">
    {legalInfo.email}
  </a>
);

export const TermsPage: FC<{ lang: LegalLang }> = ({ lang }) =>
  lang === 'fr' ? (
    <LegalLayout lang={lang} title="Conditions générales d'utilisation">
      <LegalSection title="1. Objet">
        <p>
          Les présentes conditions encadrent l'utilisation de {legalInfo.product}, un service en
          ligne de planification, de publication et de suivi statistique de contenus sur les réseaux
          sociaux, édité par {legalInfo.publisher}. Créer un compte vaut acceptation de ces
          conditions.
        </p>
      </LegalSection>
      <LegalSection title="2. Éditeur">
        <p>
          {legalInfo.publisher}, {legalInfo.legalForm.fr} exploitée par {legalInfo.operator}, RCCM{' '}
          {legalInfo.rccm}, IFU {legalInfo.ifu}, {legalInfo.address}. Contact : <Mail />.
        </p>
      </LegalSection>
      <LegalSection title="3. Compte et accès">
        <p>
          Vous vous engagez à fournir des informations exactes et à garder vos identifiants
          confidentiels. Vous êtes responsable des actions effectuées depuis votre compte et par les
          membres de votre équipe.
        </p>
      </LegalSection>
      <LegalSection title="4. Essai gratuit, plans et paiement">
        <p>
          Chaque nouvelle organisation bénéficie d'un essai gratuit de {legalInfo.trialDays()} jours, sans moyen de
          paiement. À la fin de l'essai, sans abonnement, le compte passe en lecture seule : vos
          données restent consultables, mais vous ne pouvez plus créer de publication ni connecter
          de compte, et les publications programmées ne sont plus publiées.
        </p>
        <p>
          Les plans sont facturés par marque (une entreprise ou un client, avec un compte par
          réseau), au mois ou à l'année, en francs CFA (XOF). Les prix en vigueur sont affichés dans
          l'application. Le paiement se fait d'avance pour la période choisie ; il n'y a pas de
          prélèvement automatique : vous renouvelez votre abonnement à chaque échéance. Une période
          entamée n'est pas remboursée, sauf obligation légale.
        </p>
      </LegalSection>
      <LegalSection title="5. Réseaux sociaux connectés">
        <p>
          {legalInfo.product} se connecte à vos comptes (Facebook, Instagram, LinkedIn…) par les
          interfaces officielles des plateformes, avec votre autorisation, que vous pouvez retirer à
          tout moment. Vous devez respecter les conditions de chaque plateforme. Une plateforme peut
          modifier ou interrompre son interface : {legalInfo.publisher} ne peut en être tenu
          responsable.
        </p>
      </LegalSection>
      <LegalSection title="6. Vos contenus">
        <p>
          Vous restez propriétaire des contenus que vous publiez et en êtes seul responsable. Vous
          nous autorisez à les stocker et à les transmettre aux plateformes que vous choisissez,
          uniquement pour fournir le service. Il est interdit de publier des contenus illicites,
          trompeurs, haineux, ou portant atteinte aux droits d'autrui, et d'utiliser le service pour
          du spam.
        </p>
      </LegalSection>
      <LegalSection title="7. Disponibilité">
        <p>
          Nous faisons nos meilleurs efforts pour assurer un service continu et sauvegardé chaque
          jour, sans garantie d'absence d'interruption. Des maintenances peuvent avoir lieu.
        </p>
      </LegalSection>
      <LegalSection title="8. Logiciel libre">
        <p>
          {legalInfo.product} est construit sur Postiz, logiciel libre publié sous licence
          AGPL-3.0. Le code source de la version que nous exploitons est disponible sur{' '}
          <a href={legalInfo.sourceCode} className="underline">
            {legalInfo.sourceCode}
          </a>
          . La marque, le logo et les contenus propres à {legalInfo.product} restent la propriété de{' '}
          {legalInfo.publisher}.
        </p>
      </LegalSection>
      <LegalSection title="9. Responsabilité">
        <p>
          La responsabilité de {legalInfo.publisher} est limitée aux dommages directs et, en tout
          état de cause, au montant payé pour les douze derniers mois d'abonnement.
        </p>
      </LegalSection>
      <LegalSection title="10. Suspension et résiliation">
        <p>
          Vous pouvez supprimer votre compte à tout moment depuis les réglages. Nous pouvons
          suspendre un compte qui enfreint ces conditions, après vous avoir prévenu sauf urgence.
        </p>
      </LegalSection>
      <LegalSection title="11. Modifications">
        <p>
          Nous pouvons modifier ces conditions ; vous serez informé de tout changement important
          avant son entrée en vigueur.
        </p>
      </LegalSection>
      <LegalSection title="12. Droit applicable">
        <p>
          Ces conditions sont régies par le droit béninois. À défaut d'accord amiable, tout litige
          relève du tribunal de commerce de Cotonou.
        </p>
      </LegalSection>
    </LegalLayout>
  ) : (
    <LegalLayout lang={lang} title="Terms of use">
      <LegalSection title="1. Purpose">
        <p>
          These terms govern the use of {legalInfo.product}, an online service to schedule, publish
          and measure social media content, published by {legalInfo.publisher}. Creating an account
          means accepting them. The French version prevails.
        </p>
      </LegalSection>
      <LegalSection title="2. Publisher">
        <p>
          {legalInfo.publisher}, {legalInfo.legalForm.en} run by {legalInfo.operator}, RCCM{' '}
          {legalInfo.rccm}, IFU {legalInfo.ifu}, {legalInfo.address}. Contact: <Mail />.
        </p>
      </LegalSection>
      <LegalSection title="3. Account">
        <p>
          You provide accurate information and keep your credentials confidential. You are
          responsible for what is done from your account and by your team members.
        </p>
      </LegalSection>
      <LegalSection title="4. Free trial, plans and payment">
        <p>
          Every new organization gets a {legalInfo.trialDays()}-day free trial, with no payment method. When it ends
          without a subscription, the account becomes read-only: your data stays available, but
          you cannot create posts or connect accounts, and scheduled posts are no longer published.
        </p>
        <p>
          Plans are billed per brand (one business or client, with one account per network),
          monthly or yearly, in CFA francs (XOF), at the prices shown in the app. Payment is made in
          advance for the chosen period, with no automatic debit: you renew at each due date. A
          started period is not refunded, unless required by law.
        </p>
      </LegalSection>
      <LegalSection title="5. Connected social networks">
        <p>
          {legalInfo.product} connects to your accounts (Facebook, Instagram, LinkedIn…) through the
          platforms' official interfaces, with your permission, which you can withdraw at any time.
          You must comply with each platform's terms. A platform may change or stop its interface;{' '}
          {legalInfo.publisher} cannot be held liable for it.
        </p>
      </LegalSection>
      <LegalSection title="6. Your content">
        <p>
          You own the content you publish and are solely responsible for it. You allow us to store
          it and send it to the platforms you choose, only to provide the service. Unlawful,
          misleading or hateful content, content infringing others' rights, and spam are forbidden.
        </p>
      </LegalSection>
      <LegalSection title="7. Availability">
        <p>
          We do our best to keep the service running and back it up daily, without guaranteeing it
          is never interrupted.
        </p>
      </LegalSection>
      <LegalSection title="8. Open source">
        <p>
          {legalInfo.product} is built on Postiz, free software licensed under AGPL-3.0. The source
          code of the version we run is available at{' '}
          <a href={legalInfo.sourceCode} className="underline">
            {legalInfo.sourceCode}
          </a>
          . The {legalInfo.product} name, logo and own content belong to {legalInfo.publisher}.
        </p>
      </LegalSection>
      <LegalSection title="9. Liability">
        <p>
          {legalInfo.publisher}'s liability is limited to direct damages and, in any case, to the
          amount paid over the last twelve months of subscription.
        </p>
      </LegalSection>
      <LegalSection title="10. Suspension and termination">
        <p>
          You can delete your account at any time from the settings. We may suspend an account that
          breaches these terms, after notice except in emergencies.
        </p>
      </LegalSection>
      <LegalSection title="11. Changes">
        <p>We may change these terms and will inform you of any material change beforehand.</p>
      </LegalSection>
      <LegalSection title="12. Governing law">
        <p>
          These terms are governed by the law of Benin. Failing an amicable settlement, disputes go
          to the commercial court of Cotonou.
        </p>
      </LegalSection>
    </LegalLayout>
  );

export const PrivacyPage: FC<{ lang: LegalLang; serverHost: string }> = ({
  lang,
  serverHost,
}) =>
  lang === 'fr' ? (
    <LegalLayout lang={lang} title="Politique de confidentialité">
      <LegalSection title="Responsable du traitement">
        <p>
          {legalInfo.publisher} ({legalInfo.operator}), {legalInfo.address}. Contact : <Mail />.
        </p>
      </LegalSection>
      <LegalSection title="Données traitées">
        <ul className="list-disc ps-[20px] flex flex-col gap-[4px]">
          <li>Compte : nom, adresse e-mail, mot de passe (chiffré), fuseau horaire, langue.</li>
          <li>Organisation : nom, membres de l'équipe, plan et dates d'essai ou d'abonnement.</li>
          <li>
            Comptes de réseaux sociaux connectés : identifiant, nom et photo du compte ou de la page,
            jetons d'accès fournis par la plateforme (chiffrés).
          </li>
          <li>Contenus : textes, images et vidéos de vos publications, programmation, commentaires.</li>
          <li>Statistiques de vos comptes et publications, récupérées auprès des plateformes.</li>
          <li>Paiements : montant, plan, statut de la transaction. Nous ne voyons jamais vos numéros de carte ni vos codes Mobile Money.</li>
          <li>Données techniques : adresse IP, navigateur, journaux d'erreurs.</li>
        </ul>
      </LegalSection>
      <LegalSection title="Pourquoi">
        <p>
          Fournir le service (publier, programmer, afficher vos statistiques), gérer votre compte et
          votre abonnement, assurer la sécurité et corriger les erreurs, vous informer du service.
          Ces traitements reposent sur le contrat qui nous lie et sur notre intérêt légitime à
          sécuriser le service.
        </p>
      </LegalSection>
      <LegalSection title="Données des plateformes (Meta, LinkedIn, Google…)">
        <p>
          Les données obtenues auprès des plateformes servent uniquement aux fonctions que vous
          utilisez dans {legalInfo.product}. Elles ne sont jamais vendues, ni utilisées pour de la
          publicité, ni transmises à des tiers en dehors des prestataires techniques ci-dessous.
          L'utilisation des données issues des API Google respecte la politique Google API Services
          User Data, y compris ses exigences d'usage limité (Limited Use).
        </p>
      </LegalSection>
      <LegalSection title="Qui y a accès">
        <p>
          L'équipe de {legalInfo.publisher}, et nos prestataires techniques, chacun pour sa part :
          l'hébergeur de nos serveurs{serverHost ? ` (${serverHost})` : ''}, Cloudflare (stockage
          des médias et DNS), l'agrégateur de paiement, notre service d'envoi d'e-mails, et les
          plateformes sur lesquelles vous choisissez de publier.
        </p>
      </LegalSection>
      <LegalSection title="Durée de conservation">
        <p>
          Tant que votre compte existe. À la suppression du compte, vos informations personnelles
          sont anonymisées et les accès à vos réseaux supprimés immédiatement ; vos publications et
          médias sont retirés de l'application, et effacés définitivement sous 30 jours sur simple
          demande (voir ci-dessous). Les sauvegardes sont gardées 14 jours. Les pièces comptables
          sont conservées le temps exigé par la loi.
        </p>
      </LegalSection>
      <LegalSection title="Cookies">
        <p>
          Nous n'utilisons que les cookies nécessaires au fonctionnement : session de connexion,
          langue, organisation choisie. Aucun cookie publicitaire.
        </p>
      </LegalSection>
      <LegalSection title="Vos droits">
        <p>
          Conformément au Code du numérique de la République du Bénin et, le cas échéant, au RGPD,
          vous pouvez accéder à vos données, les corriger, les exporter, les supprimer ou vous
          opposer à leur utilisation : écrivez à <Mail />. Vous pouvez aussi saisir l'Autorité de
          protection des données à caractère personnel (APDP) du Bénin. Pour supprimer vos données,
          voir aussi la page{' '}
          <a href="/data-deletion" className="underline">
            Suppression des données
          </a>
          .
        </p>
      </LegalSection>
    </LegalLayout>
  ) : (
    <LegalLayout lang={lang} title="Privacy policy">
      <LegalSection title="Controller">
        <p>
          {legalInfo.publisher} ({legalInfo.operator}), {legalInfo.address}. Contact: <Mail />.
        </p>
      </LegalSection>
      <LegalSection title="Data we process">
        <ul className="list-disc ps-[20px] flex flex-col gap-[4px]">
          <li>Account: name, e-mail address, password (hashed), time zone, language.</li>
          <li>Organization: name, team members, plan and trial or subscription dates.</li>
          <li>
            Connected social accounts: id, name and picture of the account or page, access tokens
            issued by the platform (encrypted).
          </li>
          <li>Content: texts, images and videos of your posts, schedule, comments.</li>
          <li>Statistics of your accounts and posts, fetched from the platforms.</li>
          <li>Payments: amount, plan, transaction status. We never see card numbers or Mobile Money codes.</li>
          <li>Technical data: IP address, browser, error logs.</li>
        </ul>
      </LegalSection>
      <LegalSection title="Why">
        <p>
          To provide the service (publish, schedule, show your statistics), manage your account and
          subscription, keep the service secure and fix errors, and inform you about the service,
          based on our contract and our legitimate interest in securing the service.
        </p>
      </LegalSection>
      <LegalSection title="Platform data (Meta, LinkedIn, Google…)">
        <p>
          Data obtained from the platforms is only used for the features you use in{' '}
          {legalInfo.product}. It is never sold, used for advertising, or shared with third parties
          other than the technical providers below. Use of information received from Google APIs
          adheres to the Google API Services User Data Policy, including the Limited Use
          requirements.
        </p>
      </LegalSection>
      <LegalSection title="Who can access it">
        <p>
          The {legalInfo.publisher} team and our technical providers, each for its part: our server
          host{serverHost ? ` (${serverHost})` : ''}, Cloudflare (media storage and DNS), the
          payment aggregator, our e-mail service, and the platforms you choose to publish on.
        </p>
      </LegalSection>
      <LegalSection title="Retention">
        <p>
          As long as your account exists. When it is deleted, your personal details are anonymized
          and access to your networks is removed right away; your posts and media are removed from
          the app, and permanently erased within 30 days on request (see below). Backups are kept 14
          days. Accounting records are kept as long as the law requires.
        </p>
      </LegalSection>
      <LegalSection title="Cookies">
        <p>
          Only the cookies the service needs: login session, language, selected organization. No
          advertising cookies.
        </p>
      </LegalSection>
      <LegalSection title="Your rights">
        <p>
          Under the Digital Code of the Republic of Benin and, where applicable, the GDPR, you can
          access, correct, export or delete your data, or object to its use: write to <Mail />. You
          can also contact Benin's data protection authority (APDP). See also{' '}
          <a href="/data-deletion" className="underline">
            Data deletion
          </a>
          .
        </p>
      </LegalSection>
    </LegalLayout>
  );

export const DataDeletionPage: FC<{ lang: LegalLang }> = ({ lang }) =>
  lang === 'fr' ? (
    <LegalLayout lang={lang} title="Suppression de vos données">
      <LegalSection title="Supprimer un compte de réseau social connecté">
        <p>
          Dans {legalInfo.product}, ouvrez les préférences du canal et choisissez « Supprimer » : le
          jeton d'accès et les informations du compte sont effacés. Vous pouvez aussi retirer
          l'accès depuis la plateforme (par exemple Facebook : Paramètres → Sécurité →
          Applications et sites web → {legalInfo.product} → Supprimer).
        </p>
      </LegalSection>
      <LegalSection title="Supprimer tout votre compte">
        <p>
          Réglages → Supprimer le compte. Immédiatement : votre adresse e-mail, votre nom et votre
          mot de passe sont effacés, les accès à vos réseaux sociaux sont supprimés, et les
          organisations dont vous êtes le seul administrateur sont fermées avec leurs canaux et
          publications. Pour l'effacement définitif de vos publications et médias de nos bases,
          écrivez-nous (ci-dessous).
        </p>
      </LegalSection>
      <LegalSection title="Par e-mail">
        <p>
          Écrivez à <Mail /> depuis l'adresse de votre compte en demandant la suppression de vos
          données. Nous effaçons définitivement votre compte, vos publications et vos médias, y
          compris de nos bases, et vous le confirmons sous 30 jours ; les sauvegardes disparaissent
          14 jours plus tard.
        </p>
      </LegalSection>
    </LegalLayout>
  ) : (
    <LegalLayout lang={lang} title="Deleting your data">
      <LegalSection title="Remove a connected social account">
        <p>
          In {legalInfo.product}, open the channel preferences and choose "Delete": its access token
          and account details are erased. You can also remove access from the platform (for example
          Facebook: Settings → Security → Apps and websites → {legalInfo.product} → Remove).
        </p>
      </LegalSection>
      <LegalSection title="Delete your whole account">
        <p>
          Settings → Delete account. Right away: your e-mail address, name and password are erased,
          access to your social networks is removed, and the organizations where you are the only
          admin are closed with their channels and posts. To have your posts and media permanently
          erased from our databases, write to us (below).
        </p>
      </LegalSection>
      <LegalSection title="By e-mail">
        <p>
          Write to <Mail /> from your account's address asking for your data to be deleted. We
          permanently erase your account, posts and media, including from our databases, and
          confirm it within 30 days; backups expire 14 days later.
        </p>
      </LegalSection>
    </LegalLayout>
  );

export const LegalNoticePage: FC<{ lang: LegalLang; serverHost: string }> = ({
  lang,
  serverHost,
}) => {
  const fr = lang === 'fr';
  const rows: [string, string][] = [
    [fr ? 'Service' : 'Service', legalInfo.product],
    [fr ? 'Éditeur' : 'Publisher', legalInfo.publisher],
    [fr ? 'Exploitant' : 'Operator', legalInfo.operator],
    [fr ? 'Forme juridique' : 'Legal form', legalInfo.legalForm[lang]],
    ['RCCM', `${legalInfo.rccm}${fr ? ', greffe du tribunal de commerce de Cotonou' : ', Cotonou commercial court registry'}`],
    ['IFU', legalInfo.ifu],
    [fr ? 'Adresse' : 'Address', legalInfo.address],
    [fr ? 'Responsable de la publication' : 'Publication manager', legalInfo.operator],
    ['E-mail', legalInfo.email],
    [fr ? 'Téléphone' : 'Phone', legalInfo.phone],
  ];
  return (
    <LegalLayout lang={lang} title={fr ? 'Mentions légales' : 'Legal notice'}>
      <LegalSection title={fr ? 'Éditeur' : 'Publisher'}>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-[16px] gap-y-[6px]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="opacity-70">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </LegalSection>
      <LegalSection title={fr ? 'Hébergement' : 'Hosting'}>
        <p>
          {fr ? 'Serveurs applicatifs : ' : 'Application servers: '}
          {serverHost || (fr ? 'à préciser' : 'to be specified')}.{' '}
          {fr
            ? 'Stockage des médias et DNS : Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, États-Unis.'
            : 'Media storage and DNS: Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, USA.'}
        </p>
      </LegalSection>
      <LegalSection title={fr ? 'Code source' : 'Source code'}>
        <p>
          {fr
            ? `${legalInfo.product} est construit sur Postiz (AGPL-3.0). Code source : `
            : `${legalInfo.product} is built on Postiz (AGPL-3.0). Source code: `}
          <a href={legalInfo.sourceCode} className="underline">
            {legalInfo.sourceCode}
          </a>
        </p>
      </LegalSection>
    </LegalLayout>
  );
};
