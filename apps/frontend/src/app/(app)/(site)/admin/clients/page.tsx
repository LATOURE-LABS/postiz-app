export const dynamic = 'force-dynamic';
import { AdminClientsComponent } from '@gitroom/frontend/components/admin/admin-clients.component';
import { brandName } from '@gitroom/helpers/utils/brand';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: `${brandName()} Admin Clients`,
  description: '',
};

export default async function Page() {
  return (
    <div className="bg-newBgColorInner flex-1 min-w-0 flex-col flex p-[20px] gap-[12px]">
      <AdminClientsComponent />
    </div>
  );
}
