export const dynamic = 'force-dynamic';
import { AdminAiComponent } from '@gitroom/frontend/components/admin/admin-ai.component';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Tamtam Admin AI',
  description: '',
};

export default async function Page() {
  return (
    <div className="bg-newBgColorInner flex-1 min-w-0 flex-col flex p-[20px] gap-[12px]">
      <AdminAiComponent />
    </div>
  );
}
