export const dynamic = 'force-dynamic';
import { Metadata } from 'next';
import { PrivacyPage } from '@gitroom/frontend/components/legal/legal.pages';
import { getLegalLang } from '@gitroom/frontend/components/legal/legal.layout';
import { legalInfo } from '@gitroom/frontend/components/legal/legal.info';

export const metadata: Metadata = {
  title: 'Tamtam · Confidentialité',
  description: '',
};

export default async function Page() {
  const lang = await getLegalLang();
  return <PrivacyPage lang={lang} serverHost={legalInfo.serverHost()} />;
}
