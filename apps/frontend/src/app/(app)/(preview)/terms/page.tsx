export const dynamic = 'force-dynamic';
import { Metadata } from 'next';
import { TermsPage } from '@gitroom/frontend/components/legal/legal.pages';
import { getLegalLang } from '@gitroom/frontend/components/legal/legal.layout';

export const metadata: Metadata = {
  title: 'Tamtam · Conditions d'utilisation',
  description: '',
};

export default async function Page() {
  const lang = await getLegalLang();
  return <TermsPage lang={lang} />;
}
