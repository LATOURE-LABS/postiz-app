'use client';

import { FC } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

interface AiCredits {
  used: number;
  quota: number | null;
  left: number | null;
}

const useAiCredits = () => {
  const fetch = useFetch();
  return useSWR<AiCredits>(
    '/copilot/ai-credits',
    async (url: string) => (await fetch(url)).json(),
    { refreshInterval: 30000 }
  );
};

// The AI credits left this period; nothing when the instance sets no limit
export const AiCreditsBadge: FC<{ className?: string }> = ({ className }) => {
  const t = useT();
  const { data } = useAiCredits();

  if (!data || data.quota === null || data.left === null) {
    return null;
  }

  return (
    <div
      className={clsx(
        'text-[12px] rounded-[6px] px-[8px] py-[4px] border border-newTableBorder',
        data.left === 0 ? 'text-red-500' : 'opacity-80',
        className
      )}
      title={t(
        'ai_credits_hint',
        'Every AI request uses credits according to its size. They renew every month.'
      )}
    >
      {t('ai_credits_left', 'AI credits: {{left}} / {{quota}}', {
        left: data.left,
        quota: data.quota,
      })}
    </div>
  );
};
