'use client';

import React, { FC, useCallback, useEffect, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

interface AiSettings {
  model: string;
  usdPerCredit: number;
  creditsStandard: number;
  creditsPro: number;
  creditsUltimate: number;
  creditsTrial: number;
  imageCostUsd: number;
}

interface AiAdmin {
  settings: AiSettings;
  models: { id: string; name: string; input: number; output: number }[];
  report: {
    from: string;
    totals: {
      provider: string;
      model: string;
      requests: number;
      costUsd: number;
      inputTokens: number;
      outputTokens: number;
      images: number;
      webSearches: number;
    }[];
    top: { organizationId: string; requests: number; costUsd: number }[];
  };
}

const useAiAdmin = () => {
  const fetch = useFetch();
  return useSWR<AiAdmin>('/admin/ai', async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error('Failed to load the AI settings');
    }
    return res.json();
  });
};

const usd = (value: number) => `$${value.toFixed(value < 1 ? 4 : 2)}`;

const NumberField: FC<{
  label: string;
  hint?: string;
  value: number;
  step?: string;
  onChange: (value: number) => void;
}> = ({ label, hint, value, step, onChange }) => (
  <label className="flex flex-col gap-[4px] text-[13px]">
    <span className="opacity-80">{label}</span>
    <input
      type="number"
      step={step || '1'}
      min="0"
      className="bg-newBgColor border border-newTableBorder rounded-[6px] px-[10px] py-[6px] text-[14px]"
      value={Number.isFinite(value) ? value : ''}
      onChange={(e) => onChange(parseFloat(e.target.value))}
    />
    {hint && <span className="text-[11px] opacity-60">{hint}</span>}
  </label>
);

export const AdminAiComponent: FC = () => {
  const user = useUser();
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { data, isLoading, mutate } = useAiAdmin();
  const [form, setForm] = useState<AiSettings | null>(null);

  useEffect(() => {
    if (data?.settings && !form) {
      setForm(data.settings);
    }
  }, [data, form]);

  const set = useCallback(
    (key: keyof AiSettings) => (value: number | string) =>
      setForm((current) => (current ? { ...current, [key]: value } : current)),
    []
  );

  const save = useCallback(async () => {
    if (!form) {
      return;
    }
    const res = await fetch('/admin/ai', {
      method: 'PUT',
      body: JSON.stringify({
        model: form.model,
        usdPerCredit: form.usdPerCredit,
        creditsStandard: Math.round(form.creditsStandard),
        creditsPro: Math.round(form.creditsPro),
        creditsUltimate: Math.round(form.creditsUltimate),
        creditsTrial: Math.round(form.creditsTrial),
        imageCostUsd: form.imageCostUsd,
      }),
    });
    if (!res.ok) {
      toaster.show(t('admin_ai_error', 'Could not save the AI settings'), 'warning');
      return;
    }
    toaster.show(t('admin_ai_saved', 'AI settings saved'), 'success');
    mutate();
  }, [form, fetch, toaster, t, mutate]);

  if (!user?.isSuperAdmin) {
    return (
      <div className="text-textColor p-[20px]">
        {t('admin_no_access', 'You do not have access to this page.')}
      </div>
    );
  }

  if (isLoading || !data || !form) {
    return <LoadingComponent />;
  }

  const total = data.report.totals.reduce((sum, r) => sum + r.costUsd, 0);

  return (
    <div className="flex flex-col gap-[20px] text-textColor max-w-[900px]">
      <div className="text-[20px] font-[600]">{t('admin_ai_title', 'AI')}</div>

      <div className="flex flex-col gap-[12px] bg-newBgColorInner border border-newTableBorder rounded-[8px] p-[16px]">
        <div className="text-[15px] font-[600]">
          {t('admin_ai_settings', 'Settings')}
        </div>
        <label className="flex flex-col gap-[4px] text-[13px]">
          <span className="opacity-80">
            {t('admin_ai_model', 'Claude model of the text features')}
          </span>
          <select
            className="bg-newBgColor border border-newTableBorder rounded-[6px] px-[10px] py-[6px] text-[14px]"
            value={form.model}
            onChange={(e) => set('model')(e.target.value)}
          >
            {data.models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name} (${model.input} / ${model.output}{' '}
                {t('admin_ai_per_million', 'per million tokens')})
              </option>
            ))}
          </select>
        </label>
        <NumberField
          label={t('admin_ai_usd_per_credit', 'Value of one credit (USD)')}
          hint={t(
            'admin_ai_usd_per_credit_hint',
            'Every AI request debits its real cost divided by this value. Set it to the cost of one generated post.'
          )}
          step="0.001"
          value={form.usdPerCredit}
          onChange={set('usdPerCredit')}
        />
        <div className="grid grid-cols-2 gap-[12px]">
          <NumberField
            label={t('admin_ai_credits_standard', 'Credits per month: Solo')}
            value={form.creditsStandard}
            onChange={set('creditsStandard')}
          />
          <NumberField
            label={t('admin_ai_credits_pro', 'Credits per month: Pro')}
            value={form.creditsPro}
            onChange={set('creditsPro')}
          />
          <NumberField
            label={t('admin_ai_credits_ultimate', 'Credits per month: Agency')}
            value={form.creditsUltimate}
            onChange={set('creditsUltimate')}
          />
          <NumberField
            label={t('admin_ai_credits_trial', 'Credits for the whole trial')}
            value={form.creditsTrial}
            onChange={set('creditsTrial')}
          />
        </div>
        <NumberField
          label={t('admin_ai_image_cost', 'Real cost of one generated image (USD)')}
          step="0.001"
          value={form.imageCostUsd}
          onChange={set('imageCostUsd')}
        />
        <div>
          <button
            className="bg-btnPrimary text-white rounded-[6px] px-[16px] py-[8px] text-[14px]"
            onClick={save}
          >
            {t('save', 'Save')}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-[12px] bg-newBgColorInner border border-newTableBorder rounded-[8px] p-[16px]">
        <div className="text-[15px] font-[600]">
          {t('admin_ai_this_month', 'This month')}: {usd(total)}
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="opacity-70 text-start">
              <th className="text-start py-[4px]">{t('admin_ai_col_model', 'Model')}</th>
              <th className="text-start py-[4px]">{t('admin_ai_col_requests', 'Requests')}</th>
              <th className="text-start py-[4px]">{t('admin_ai_col_tokens', 'Tokens in / out')}</th>
              <th className="text-start py-[4px]">{t('admin_ai_col_extra', 'Images / searches')}</th>
              <th className="text-start py-[4px]">{t('admin_ai_col_cost', 'Cost')}</th>
            </tr>
          </thead>
          <tbody>
            {data.report.totals.map((row) => (
              <tr key={`${row.provider}-${row.model}`} className="border-t border-newTableBorder">
                <td className="py-[6px]">{row.model}</td>
                <td className="py-[6px]">{row.requests}</td>
                <td className="py-[6px]">
                  {row.inputTokens.toLocaleString()} / {row.outputTokens.toLocaleString()}
                </td>
                <td className="py-[6px]">
                  {row.images} / {row.webSearches}
                </td>
                <td className="py-[6px]">{usd(row.costUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="text-[13px] opacity-70">
          {t('admin_ai_top', 'Largest spenders this month (organization id)')}
        </div>
        <ul className="text-[13px] flex flex-col gap-[4px]">
          {data.report.top.map((row) => (
            <li key={row.organizationId}>
              {row.organizationId} · {row.requests}{' '}
              {t('admin_ai_requests', 'requests')} · {usd(row.costUsd)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
