'use client';

import { useCallback, useEffect } from 'react';
import useSWR from 'swr';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { MainBillingComponent } from './main.billing.component';
export const BillingComponent = () => {
  const fetch = useFetch();
  const load = useCallback(async (path: string) => {
    return await (await fetch(path)).json();
  }, []);
  // billing handled by an external service (EXTERNAL_BILLING_URL): the page
  // only sends the customer there, with a signed link
  const { isLoading: isLoadingExternal, data: external } = useSWR<{
    url: string | null;
  }>('/billing/external-checkout', load, { revalidateOnFocus: false });
  const inApp = !isLoadingExternal && !external?.url;
  useEffect(() => {
    if (external?.url) {
      window.location.replace(external.url);
    }
  }, [external?.url]);
  const { isLoading: isLoadingTier } = useSWR(
    inApp ? '/user/subscription/tiers' : null,
    load
  );
  const { isLoading: isLoadingSubscription, data: subscription } = useSWR(
    inApp ? '/user/subscription' : null,
    load
  );
  if (!inApp || isLoadingSubscription || isLoadingTier) {
    return <LoadingComponent />;
  }
  return <MainBillingComponent sub={subscription?.subscription} />;
};
