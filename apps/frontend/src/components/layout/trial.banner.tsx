'use client';

import { FC } from 'react';
import Link from 'next/link';
import dayjs from 'dayjs';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  daysLeft as daysLeftUntil,
  graceEndsAt,
  REMINDER_DAYS,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/prepaid';

// trialEndsAt is only sent for an organization on a trial without a
// subscription (TRIAL_DAYS on the backend); paidUntil for a prepaid plan
// (FeexPay), shown from 7 days before its end and during the grace period
export const TrialBanner: FC = () => {
  const user = useUser();
  const t = useT();

  if (user?.paidUntil) {
    return <PaidUntilBanner paidUntil={user.paidUntil} />;
  }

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

const PaidUntilBanner: FC<{ paidUntil: string }> = ({ paidUntil }) => {
  const t = useT();
  const left = daysLeftUntil(new Date(paidUntil));
  if (left > Math.max(...REMINDER_DAYS)) {
    return null;
  }

  const renew = (
    <Link href="/billing" className="ms-[8px] underline font-[600]">
      {t('prepaid_renew', 'Renew')}
    </Link>
  );

  if (left >= 0) {
    return (
      <div className="bg-blue-600 text-white px-[16px] py-[8px] text-center rounded-[8px] text-[14px] font-[500]">
        {left === 0
          ? t('prepaid_ends_today', 'Your subscription ends today')
          : left === 1
          ? t('prepaid_ends_tomorrow', 'Your subscription ends tomorrow')
          : t('prepaid_days_left', 'Your subscription ends in {{days}} days', {
              days: left,
            })}
        {renew}
      </div>
    );
  }

  return (
    <div className="bg-red-600 text-white px-[16px] py-[8px] text-center rounded-[8px] text-[14px] font-[500]">
      {t(
        'prepaid_expired',
        'Your subscription ended on {{date}}. Without renewal, your account becomes read-only on {{suspended}}.',
        {
          date: dayjs(paidUntil).format('DD/MM/YYYY'),
          suspended: dayjs(graceEndsAt(new Date(paidUntil))).format(
            'DD/MM/YYYY'
          ),
          interpolation: { escapeValue: false },
        }
      )}
      {renew}
    </div>
  );
};
