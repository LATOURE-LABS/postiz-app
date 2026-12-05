export const dynamic = 'force-dynamic';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';
import { FeexpayPayComponent } from '@gitroom/frontend/components/billing/feexpay.pay.component';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Tamtam' : 'Gitroom'} Payment`,
  description: '',
};

export default async function Page() {
  return (
    <div className="bg-newBgColorInner flex-1 flex-col flex p-[20px] gap-[12px]">
      <FeexpayPayComponent />
    </div>
  );
}
