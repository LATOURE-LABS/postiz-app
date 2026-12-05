'use client';

import React, { FC, useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { Slider } from '@gitroom/react/form/slider';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';

interface NetworkRow {
  identifier: string;
  name: string;
  enabled: boolean;
  hiddenByEnv: boolean;
}

const useNetworksList = () => {
  const fetch = useFetch();
  return useSWR<NetworkRow[]>('/admin/networks', async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error('Failed to load networks');
    }
    return res.json();
  });
};

const NetworkLine: FC<{
  network: NetworkRow;
  onChange: (identifier: string, enabled: boolean) => void;
}> = ({ network, onChange }) => {
  return (
    <div className="flex items-center gap-[12px] px-[12px] py-[10px] border-b border-newTableBorder last:border-b-0">
      <img
        src={`/icons/platforms/${network.identifier}.png`}
        alt=""
        className="w-[28px] h-[28px] rounded-[6px]"
      />
      <div className="flex flex-col flex-1 min-w-0">
        <div className="text-[14px] font-[500]">{network.name}</div>
        <div className="text-[12px] opacity-60">
          {network.identifier}
          {network.hiddenByEnv && ' · hidden by HIDDEN_PROVIDERS'}
        </div>
      </div>
      <Slider
        value={network.enabled ? 'on' : 'off'}
        fill={true}
        label={network.name}
        onChange={(value) => onChange(network.identifier, value === 'on')}
      />
    </div>
  );
};

export const AdminNetworksComponent: FC = () => {
  const user = useUser();
  const fetch = useFetch();
  const toaster = useToaster();
  const { data, isLoading, mutate } = useNetworksList();

  const setEnabled = useCallback(
    async (identifier: string, enabled: boolean) => {
      const res = await fetch(`/admin/networks/${identifier}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) {
        toaster.show('Could not save the network', 'warning');
        return;
      }
      mutate(await res.json(), { revalidate: false });
      toaster.show(
        enabled ? 'Network opened to new channels' : 'Network closed to new channels',
        'success'
      );
    },
    [mutate]
  );

  if (!user?.isSuperAdmin) {
    return (
      <div className="text-textColor p-[20px]">
        You do not have access to this page.
      </div>
    );
  }

  const enabledCount = data?.filter((p) => p.enabled).length || 0;

  return (
    <div className="flex flex-col gap-[16px] text-textColor">
      <div className="flex items-center justify-between">
        <div className="text-[20px] font-[600]">Networks</div>
        <div className="text-[13px] opacity-70">
          {data ? `${enabledCount} / ${data.length} open` : ''}
        </div>
      </div>
      <div className="text-[13px] opacity-70">
        Only the networks switched on here can be connected as new channels.
        Switching one off hides it from the add-channel screen; channels already
        connected keep publishing and can still reconnect.
      </div>
      {isLoading ? (
        <LoadingComponent />
      ) : (
        <div className="bg-newBgColorInner border border-newTableBorder rounded-[8px]">
          {(data || []).map((network) => (
            <NetworkLine
              key={network.identifier}
              network={network}
              onChange={setEnabled}
            />
          ))}
        </div>
      )}
    </div>
  );
};
