'use client';

import React, { FC, useCallback, useState } from 'react';
import useSWR from 'swr';
import { useDebounce } from 'use-debounce';
import dayjs from 'dayjs';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  offeredTiers,
  pricing,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';

type ClientStatus = 'subscribed' | 'trial' | 'trial_ended' | 'free';

interface ClientRow {
  id: string;
  name: string;
  email: string | null;
  members: number;
  createdAt: string;
  trialEndsAt: string | null;
  status: ClientStatus;
  tier: string;
  subscription: { period: string; provider: string; createdAt: string } | null;
  channels: number;
  brands: number;
  aiCostUsd: number;
}

interface ClientsList {
  total: number;
  page: number;
  clients: ClientRow[];
}

interface ClientsStats {
  total: number;
  inTrial: number;
  trialEnded: number;
  subscribed: number;
  perTier: { tier: string; count: number }[];
  signupsPerWeek: { week: string; count: number }[];
}

const PAGE_SIZE = 20;

// neutral tier labels (plan_name_<TIER> translations); an external billing
// service names and sells the plans
const planName = (t: ReturnType<typeof useT>, tier: string) =>
  t(`plan_name_${tier}`, tier.charAt(0) + tier.slice(1).toLowerCase());

const useClientsList = (search: string, page: number) => {
  const fetch = useFetch();
  return useSWR<ClientsList>(
    `/admin/clients?search=${encodeURIComponent(search)}&page=${page}&limit=${PAGE_SIZE}`,
    async (url: string) => {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error('Failed to load clients');
      }
      return res.json();
    },
    { keepPreviousData: true }
  );
};

const useClientsStats = () => {
  const fetch = useFetch();
  return useSWR<ClientsStats>('/admin/clients-stats', async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error('Failed to load stats');
    }
    return res.json();
  });
};

const statusStyle: Record<ClientStatus, string> = {
  subscribed: 'bg-green-700',
  trial: 'bg-blue-600',
  trial_ended: 'bg-red-600',
  free: 'bg-gray-600',
};

const StatCard: FC<{ label: string; value: React.ReactNode }> = ({
  label,
  value,
}) => (
  <div className="flex flex-col gap-[4px] bg-newBgColorInner border border-newTableBorder rounded-[8px] px-[16px] py-[12px] min-w-[140px]">
    <div className="text-[12px] opacity-70">{label}</div>
    <div className="text-[22px] font-[600]">{value}</div>
  </div>
);

const Stats: FC = () => {
  const t = useT();
  const { data } = useClientsStats();
  if (!data) {
    return null;
  }
  const max = Math.max(1, ...data.signupsPerWeek.map((w) => w.count));
  return (
    <div className="flex flex-col gap-[12px]">
      <div className="flex flex-wrap gap-[12px]">
        <StatCard label={t('admin_clients_total', 'Organizations')} value={data.total} />
        <StatCard label={t('admin_clients_in_trial', 'In trial')} value={data.inTrial} />
        <StatCard
          label={t('admin_clients_trial_ended', 'Trial ended, not subscribed')}
          value={data.trialEnded}
        />
        <StatCard
          label={t('admin_clients_subscribed', 'Subscribed')}
          value={
            <span>
              {data.subscribed}
              <span className="text-[12px] font-[400] opacity-70 ms-[8px]">
                {data.perTier
                  .map((p) => `${planName(t, p.tier)} ${p.count}`)
                  .join(' · ')}
              </span>
            </span>
          }
        />
      </div>
      <div className="flex flex-col gap-[6px] bg-newBgColorInner border border-newTableBorder rounded-[8px] px-[16px] py-[12px]">
        <div className="text-[12px] opacity-70">
          {t('admin_clients_signups_per_week', 'Sign-ups per week')}
        </div>
        <div className="flex items-end gap-[8px] h-[80px]">
          {data.signupsPerWeek.map((w) => (
            <div
              key={w.week}
              className="flex flex-col items-center justify-end gap-[4px] flex-1 h-full"
              title={`${w.week}: ${w.count}`}
            >
              <div className="text-[11px]">{w.count}</div>
              <div
                className="w-full bg-btnPrimary rounded-t-[4px]"
                style={{ height: `${(w.count / max) * 56}px` }}
              />
              <div className="text-[10px] opacity-60">
                {dayjs(w.week).format('DD/MM')}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const ClientLine: FC<{ client: ClientRow; onChange: () => void }> = ({
  client,
  onChange,
}) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();

  const extendTrial = useCallback(
    async (days: number) => {
      const res = await fetch(`/admin/clients/${client.id}/trial`, {
        method: 'PUT',
        body: JSON.stringify({ days }),
      });
      if (!res.ok) {
        toaster.show(t('admin_clients_error', 'Could not save'), 'warning');
        return;
      }
      toaster.show(t('admin_clients_trial_extended', 'Trial extended'), 'success');
      onChange();
    },
    [client.id, onChange, fetch, toaster, t]
  );

  const setPlan = useCallback(
    async (tier: string) => {
      if (
        !(await deleteDialog(
          t('admin_clients_set_plan_confirm', 'Give the {{plan}} plan to {{name}}?', {
            plan: planName(t, tier),
            name: client.name,
          }),
          t('confirm', 'Confirm')
        ))
      ) {
        return;
      }
      const res = await fetch(`/admin/clients/${client.id}/plan`, {
        method: 'PUT',
        body: JSON.stringify({ tier }),
      });
      if (!res.ok) {
        toaster.show(t('admin_clients_error', 'Could not save'), 'warning');
        return;
      }
      toaster.show(t('admin_clients_plan_set', 'Plan activated'), 'success');
      onChange();
    },
    [client.id, client.name, onChange, fetch, toaster, t]
  );

  const removePlan = useCallback(async () => {
    if (
      !(await deleteDialog(
        t(
          'admin_clients_remove_plan_confirm',
          'Remove the plan of {{name}}? The organization becomes read-only.',
          { name: client.name }
        ),
        t('remove', 'Remove')
      ))
    ) {
      return;
    }
    const res = await fetch(`/admin/clients/${client.id}/plan`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      toaster.show(t('admin_clients_error', 'Could not save'), 'warning');
      return;
    }
    toaster.show(t('admin_clients_plan_removed', 'Plan removed'), 'success');
    onChange();
  }, [client.id, client.name, onChange, fetch, toaster, t]);

  const statusLabel: Record<ClientStatus, string> = {
    subscribed: t('admin_clients_status_subscribed', 'Subscribed'),
    trial: t('admin_clients_status_trial', 'Trial'),
    trial_ended: t('admin_clients_status_trial_ended', 'Trial ended'),
    free: t('admin_clients_status_free', 'No plan'),
  };

  return (
    <tr className="border-b border-newTableBorder last:border-b-0 text-[13px]">
      <td className="px-[12px] py-[10px]">
        <div className="font-[500]">{client.name}</div>
        <div className="text-[12px] opacity-60">{client.email}</div>
      </td>
      <td className="px-[12px] py-[10px]">
        <span
          className={`${statusStyle[client.status]} text-white rounded-[4px] px-[6px] py-[2px] text-[12px]`}
        >
          {statusLabel[client.status]}
        </span>
        <div className="text-[12px] opacity-60 mt-[4px]">
          {planName(t, client.tier)}
        </div>
      </td>
      <td className="px-[12px] py-[10px] whitespace-nowrap">
        {client.trialEndsAt ? dayjs(client.trialEndsAt).format('DD/MM/YYYY') : '-'}
      </td>
      <td className="px-[12px] py-[10px]">
        {client.channels} / {client.brands}
      </td>
      <td className="px-[12px] py-[10px] whitespace-nowrap">
        ${client.aiCostUsd.toFixed(2)}
      </td>
      <td className="px-[12px] py-[10px] whitespace-nowrap">
        {dayjs(client.createdAt).format('DD/MM/YYYY')}
      </td>
      <td className="px-[12px] py-[10px]">
        <div className="flex flex-wrap gap-[6px] items-center">
          {client.status !== 'subscribed' && (
            <>
              <button
                className="bg-blue-600 text-white rounded-[4px] px-[8px] py-[4px] text-[12px]"
                onClick={() => extendTrial(7)}
              >
                {t('admin_clients_trial_plus', '+{{days}} days', { days: 7 })}
              </button>
              <button
                className="bg-blue-600 text-white rounded-[4px] px-[8px] py-[4px] text-[12px]"
                onClick={() => extendTrial(14)}
              >
                {t('admin_clients_trial_plus', '+{{days}} days', { days: 14 })}
              </button>
            </>
          )}
          {client.status !== 'subscribed' && (
            <select
              className="bg-newBgColor border border-newTableBorder rounded-[4px] px-[6px] py-[4px] text-[12px]"
              value=""
              onChange={(e) => e.target.value && setPlan(e.target.value)}
            >
              <option value="">
                {t('admin_clients_give_plan', 'Give a plan…')}
              </option>
              {offeredTiers.map((tier) => (
                <option key={tier} value={tier}>
                  {planName(t, tier)} ({pricing[tier].brands})
                </option>
              ))}
            </select>
          )}
          {client.status === 'subscribed' && (
            <button
              className="bg-red-600 text-white rounded-[4px] px-[8px] py-[4px] text-[12px]"
              onClick={removePlan}
            >
              {t('admin_clients_remove_plan', 'Remove plan')}
            </button>
          )}
        </div>
      </td>
    </tr>
  );
};

export const AdminClientsComponent: FC = () => {
  const user = useUser();
  const t = useT();
  const [search, setSearch] = useState('');
  const [debouncedSearch] = useDebounce(search, 400);
  const [page, setPage] = useState(0);
  const { data, isLoading, mutate } = useClientsList(debouncedSearch, page);
  const { mutate: mutateStats } = useClientsStats();

  const refresh = useCallback(() => {
    mutate();
    mutateStats();
  }, [mutate, mutateStats]);

  if (!user?.isSuperAdmin) {
    return (
      <div className="text-textColor p-[20px]">
        {t('admin_no_access', 'You do not have access to this page.')}
      </div>
    );
  }

  const pages = data ? Math.ceil(data.total / PAGE_SIZE) : 0;

  return (
    <div className="flex flex-col gap-[16px] text-textColor">
      <div className="text-[20px] font-[600]">
        {t('admin_clients_title', 'Clients')}
      </div>
      <Stats />
      <input
        className="bg-newBgColor border border-newTableBorder rounded-[8px] px-[12px] py-[8px] text-[14px]"
        placeholder={t('admin_clients_search', 'Search by name, e-mail or id')}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(0);
        }}
      />
      {isLoading ? (
        <LoadingComponent />
      ) : (
        <div className="bg-newBgColorInner border border-newTableBorder rounded-[8px] overflow-x-auto">
          <table className="w-full text-start">
            <thead>
              <tr className="border-b border-newTableBorder text-[12px] opacity-70 text-start">
                <th className="px-[12px] py-[8px] text-start">
                  {t('admin_clients_col_client', 'Client')}
                </th>
                <th className="px-[12px] py-[8px] text-start">
                  {t('admin_clients_col_plan', 'Plan')}
                </th>
                <th className="px-[12px] py-[8px] text-start">
                  {t('admin_clients_col_trial_end', 'Trial end')}
                </th>
                <th className="px-[12px] py-[8px] text-start">
                  {t('admin_clients_col_channels_brands', 'Channels / brands')}
                </th>
                <th className="px-[12px] py-[8px] text-start">
                  {t('admin_clients_col_ai', 'AI this month')}
                </th>
                <th className="px-[12px] py-[8px] text-start">
                  {t('admin_clients_col_created', 'Signed up')}
                </th>
                <th className="px-[12px] py-[8px] text-start">
                  {t('admin_clients_col_actions', 'Actions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {(data?.clients || []).map((client) => (
                <ClientLine key={client.id} client={client} onChange={refresh} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="flex gap-[8px] items-center justify-end text-[13px]">
          <button disabled={page === 0} onClick={() => setPage(page - 1)}>
            ‹
          </button>
          <span>
            {page + 1} / {pages}
          </span>
          <button disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
            ›
          </button>
        </div>
      )}
    </div>
  );
};
