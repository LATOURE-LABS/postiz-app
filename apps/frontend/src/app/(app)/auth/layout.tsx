import { getT } from '@gitroom/react/translation/get.translation.service.backend';

export const dynamic = 'force-dynamic';
import { ReactNode } from 'react';
import loadDynamic from 'next/dynamic';
import { AttributionComponent } from '@gitroom/frontend/components/auth/attribution.component';
import { LogoTextComponent } from '@gitroom/frontend/components/ui/logo-text.component';
import { MantineWrapper } from '@gitroom/react/helpers/mantine.wrapper';
import { Toaster } from '@gitroom/react/toaster/toaster';
import { legalInfo } from '@gitroom/frontend/components/legal/legal.info';
import { LaunchNotice } from '@gitroom/frontend/components/layout/launch.notice.component';
const ReturnUrlComponent = loadDynamic(() => import('./return.url.component'));

const BenefitIcon = ({ d }: { d: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
  >
    <path
      d={d}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export default async function AuthLayout({
  children,
}: {
  children: ReactNode;
}) {
  const t = await getT();
  const legal = legalInfo();

  const benefits = [
    {
      icon: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
      title: t(
        'auth_benefit_channels_title',
        'Facebook, Instagram and LinkedIn in one place'
      ),
      description: t(
        'auth_benefit_channels_description',
        'Write, schedule and publish to all your channels from a single calendar.'
      ),
    },
    {
      icon: 'M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
      title: t(
        'auth_benefit_brands_title',
        'Plans per brand, for businesses and agencies'
      ),
      description: t(
        'auth_benefit_brands_description',
        'Manage each brand or client on its own, with the plan that fits it.'
      ),
    },
    {
      icon: 'M3 3v18h18M7 15l4-4 3 3 5-6',
      title: t('auth_benefit_analytics_title', 'Analytics that matter'),
      description: t(
        'auth_benefit_analytics_description',
        'See what works on each network and post at the right time.'
      ),
    },
    {
      icon: 'M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
      title: t('auth_benefit_local_title', 'Made in Benin, prices in FCFA'),
      description: t(
        'auth_benefit_local_description',
        'Start with a 14-day free trial, no card required.'
      ),
    },
  ];

  return (
    <MantineWrapper>
      <Toaster />
      <LaunchNotice />
      <div className="bg-[#0E0E0E] flex flex-1 p-[12px] gap-[12px] min-h-screen w-screen text-white">
        {/*<style>{`html, body {overflow-x: hidden;}`}</style>*/}
        <ReturnUrlComponent />
        <AttributionComponent />
        <div className="flex flex-col py-[40px] px-[20px] flex-1 lg:w-[600px] lg:flex-none rounded-[12px] text-white p-[12px] bg-[#1A1919]">
          <div className="w-full max-w-[440px] mx-auto justify-center gap-[20px] h-full flex flex-col text-white">
            <LogoTextComponent />
            <div className="flex">{children}</div>
          </div>
        </div>
        <div className="flex-1 hidden lg:flex flex-col items-center justify-center px-[40px] py-[40px]">
          <div className="w-full max-w-[560px] flex flex-col gap-[32px]">
            <div className="flex flex-col gap-[12px]">
              <h1 className="text-[40px] font-[600] leading-[1.15] text-balance">
                {t('auth_tagline', 'Your posts, at the right time, everywhere.')}
              </h1>
              <div className="text-[16px] text-newTableTextFocused">
                {legal.hasPublisher
                  ? t('brand_by_publisher', '{{brand}} by {{publisher}}', {
                      publisher: legal.publisher,
                    })
                  : legal.product}
              </div>
            </div>
            <div className="flex flex-col gap-[12px]">
              {benefits.map((benefit) => (
                <div
                  key={benefit.icon}
                  className="flex gap-[16px] p-[20px] rounded-[12px] bg-[#1A1919] border border-[#252525]"
                >
                  <div className="w-[40px] h-[40px] shrink-0 rounded-[10px] bg-[#612BD3]/20 text-newTableTextFocused flex items-center justify-center">
                    <BenefitIcon d={benefit.icon} />
                  </div>
                  <div className="flex flex-col gap-[4px]">
                    <div className="text-[16px] font-[600]">
                      {benefit.title}
                    </div>
                    <div className="text-[14px] text-[#9C9C9C]">
                      {benefit.description}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </MantineWrapper>
  );
}
