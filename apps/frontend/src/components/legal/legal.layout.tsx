import { FC, ReactNode } from 'react';
import Link from 'next/link';
import { cookies, headers } from 'next/headers';
import {
  cookieName,
  headerName,
} from '@gitroom/react/translation/i18n.config';
import { legalInfo, LegalLang } from '@gitroom/frontend/components/legal/legal.info';
import { LaunchNotice } from '@gitroom/frontend/components/layout/launch.notice.component';

// The language of a legal page: the visitor's language cookie, else the one
// the proxy picked from the browser (headerName), French otherwise
export const getLegalLang = async (): Promise<LegalLang> => {
  const value =
    (await cookies()).get(cookieName)?.value ||
    (await headers()).get(headerName);
  return value === 'en' ? 'en' : 'fr';
};

const links: Record<LegalLang, { href: string; label: string }[]> = {
  fr: [
    { href: '/terms', label: "Conditions d'utilisation" },
    { href: '/privacy', label: 'Confidentialité' },
    { href: '/data-deletion', label: 'Suppression des données' },
    { href: '/legal-notice', label: 'Mentions légales' },
  ],
  en: [
    { href: '/terms', label: 'Terms of use' },
    { href: '/privacy', label: 'Privacy' },
    { href: '/data-deletion', label: 'Data deletion' },
    { href: '/legal-notice', label: 'Legal notice' },
  ],
};

export const LegalSection: FC<{ title: string; children: ReactNode }> = ({
  title,
  children,
}) => (
  <section className="flex flex-col gap-[8px]">
    <h2 className="text-[18px] font-[600]">{title}</h2>
    <div className="flex flex-col gap-[8px] text-[14px] leading-[1.6] opacity-90">
      {children}
    </div>
  </section>
);

export const LegalLayout: FC<{
  lang: LegalLang;
  title: string;
  children: ReactNode;
}> = ({ lang, title, children }) => {
  const legal = legalInfo();
  return (
    <div className="min-h-screen w-full bg-newBgColor text-newTextColor">
      <LaunchNotice />
      <div className="max-w-[820px] mx-auto px-[20px] py-[40px] flex flex-col gap-[28px]">
        <div className="flex items-center justify-between gap-[12px] flex-wrap">
          <Link href="/" className="text-[20px] font-[600]">
            {legal.product}
          </Link>
          <nav className="flex gap-[14px] flex-wrap text-[13px] opacity-80">
            {links[lang].map((l) => (
              <Link key={l.href} href={l.href} className="hover:underline">
                {l.label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex flex-col gap-[6px]">
          <h1 className="text-[28px] font-[600]">{title}</h1>
          <div className="text-[13px] opacity-60">
            {lang === 'fr' ? 'Dernière mise à jour : ' : 'Last updated: '}
            {legal.updatedAt}
          </div>
        </div>
        {children}
        <div className="text-[12px] opacity-60 border-t border-newTableBorder pt-[16px]">
          {legal.website && !legal.hasPublisher ? (
            <a href={legal.website} className="underline">
              {legal.product}
            </a>
          ) : (
            legal.product
          )}
          {legal.hasPublisher && (
            <>
              {' '}·{' '}
              {lang === 'fr' ? 'un produit de' : 'a product of'}{' '}
              {legal.website ? (
                <a href={legal.website} className="underline">
                  {legal.publisher}
                </a>
              ) : (
                legal.publisher
              )}
            </>
          )}
          {!!legal.email && <> · {legal.email}</>}
        </div>
      </div>
    </div>
  );
};
