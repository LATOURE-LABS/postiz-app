import { MediaLayoutComponent } from '@gitroom/frontend/components/new-layout/layout.media.component';
import { brandName } from '@gitroom/helpers/utils/brand';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? brandName() : 'Gitroom'} Media`,
  description: '',
};

export default async function Page() {
  return <MediaLayoutComponent />
}
