import { redirect } from 'next/navigation';
export const dynamic = 'force-dynamic';

// The lifetime deal is a Postiz Cloud offer, not sold on this install.
export default async function Page() {
  return redirect('/billing');
}
