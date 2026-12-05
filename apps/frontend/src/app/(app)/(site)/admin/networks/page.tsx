export const dynamic = 'force-dynamic';
import { AdminNetworksComponent } from '@gitroom/frontend/components/admin/admin-networks.component';
import { brandName } from '@gitroom/helpers/utils/brand';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? brandName() : 'Gitroom'} Admin Networks`,
  description: '',
};

export default async function Page() {
  return (
    <div className="bg-newBgColorInner flex-1 min-w-0 flex-col flex p-[20px] gap-[12px]">
      <AdminNetworksComponent />
    </div>
  );
}
