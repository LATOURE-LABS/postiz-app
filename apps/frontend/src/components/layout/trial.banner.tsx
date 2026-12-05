'use client';

import { FC } from 'react';
import Link from 'next/link';
import dayjs from 'dayjs';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// trialEndsAt is only sent for an organization on a trial without a
// subscription (TRIAL_DAYS on the backend)
export const TrialBanner: FC = () => {
  const user = useUser();
  const t = useT();

  if (!user?.trialEndsAt) {
    return null;
  }

  const daysLeft = Math.ceil(
    dayjs(user.trialEndsAt).diff(dayjs(), 'hour', true) / 24
  );

  const choosePlan = (
    <Link href="/billing" className="ms-[8px] underline font-[600]">
      {t('trial_choose_plan', 'Choose a plan')}
    </Link>
  );

  if (daysLeft > 0) {
    return (
      <div className="bg-blue-600 text-white px-[16px] py-[8px] text-center rounded-[8px] text-[14px] font-[500]">
        {daysLeft === 1
          ? t('trial_last_day', 'Free trial: this is your last day')
          : t('trial_days_left', 'Free trial: {{days}} days left', {
              days: daysLeft,
            })}
        {choosePlan}
      </div>
    );
  }

  return (
    <div className="bg-red-600 text-white px-[16px] py-[8px] text-center rounded-[8px] text-[14px] font-[500]">
      {t(
        'trial_ended',
        'Your free trial has ended: scheduled posts are no longer published and nothing new can be created.'
      )}
      {choosePlan}
    </div>
  );
};
