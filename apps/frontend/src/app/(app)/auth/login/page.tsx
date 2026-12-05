export const dynamic = 'force-dynamic';
import { Login } from '@gitroom/frontend/components/auth/login';
import { brandName } from '@gitroom/helpers/utils/brand';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';
export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? brandName() : 'Gitroom'} Login`,
  description: '',
};
export default async function Auth() {
  return <Login />;
}
