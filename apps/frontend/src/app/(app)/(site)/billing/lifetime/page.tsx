import { redirect } from 'next/navigation';
export const dynamic = 'force-dynamic';

// The lifetime deal is a Postiz Cloud offer, Tamtam does not sell it.
export default async function Page() {
  return redirect('/billing');
}
