'use client';

import { FC, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import clsx from 'clsx';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import dayjs from 'dayjs';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import ReactLoading from '@gitroom/frontend/components/layout/loading';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import type { FeexpayChannel } from '@gitroom/nestjs-libraries/services/payment/feexpay/feexpay.channels';

interface PaymentView {
  id: string;
  status: 'CREATED' | 'PENDING' | 'SUCCESSFUL' | 'FAILED';
  tier: string;
  period: 'MONTHLY' | 'YEARLY';
  amount: number;
  currency: string;
  method: string | null;
  failureReason: string | null;
  periodEnd: string | null;
  redirectUrl?: string;
}

const POLL_EVERY_MS = 4000;
// a Mobile Money request expires on the phone after a few minutes
const POLL_FOR_MS = 5 * 60 * 1000;

const CARD_COUNTRIES = [
  ['BJ', 'Bénin'],
  ['CI', "Côte d'Ivoire"],
  ['SN', 'Sénégal'],
  ['TG', 'Togo'],
  ['BF', 'Burkina Faso'],
  ['ML', 'Mali'],
  ['NE', 'Niger'],
  ['CG', 'Congo'],
  ['CM', 'Cameroun'],
  ['FR', 'France'],
  ['BE', 'Belgique'],
  ['CA', 'Canada'],
  ['US', 'États-Unis'],
];

export const formatFcfa = (amount: number) =>
  `${new Intl.NumberFormat('fr-FR').format(amount)} FCFA`;

const inputClass =
  'h-[44px] px-[12px] rounded-[8px] border border-newTableBorder bg-newBgColor text-textColor text-[15px] outline-none focus:border-btnPrimary w-full';

export const FeexpayPayComponent: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const toast = useToaster();
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const { id } = useParams<{ id: string }>();

  const load = useCallback(
    async (path: string) => {
      const response = await fetch(path);
      if (!response.ok) {
        throw new Error(String(response.status));
      }
      return response.json();
    },
    [fetch]
  );

  const {
    data: payment,
    error,
    mutate: setPayment,
  } = useSWR<PaymentView>(`/billing/feexpay/payments/${id}`, load, {
    revalidateOnFocus: false,
  });
  const { data: channels } = useSWR<FeexpayChannel[]>(
    '/billing/feexpay/channels',
    load,
    { revalidateOnFocus: false }
  );

  const [tab, setTab] = useState<'momo' | 'card'>('momo');
  const [country, setCountry] = useState('BJ');
  const [channelId, setChannelId] = useState('mtn');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [city, setCity] = useState('');
  const [cardCountry, setCardCountry] = useState('BJ');
  const [zip, setZip] = useState('');
  const [sending, setSending] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const pollUntil = useRef(0);

  const countries = useMemo(
    () =>
      Array.from(
        new Map((channels || []).map((c) => [c.country, c.countryName]))
      ),
    [channels]
  );
  const countryChannels = useMemo(
    () => (channels || []).filter((c) => c.country === country),
    [channels, country]
  );
  const channel = countryChannels.find((c) => c.id === channelId);

  useEffect(() => {
    if (countryChannels.length && !countryChannels.some((c) => c.id === channelId)) {
      setChannelId(countryChannels[0].id);
    }
  }, [countryChannels, channelId]);

  // back from FeexPay's card page (or Wave / Orange): the payment is
  // pending, wait for its final status
  useEffect(() => {
    if (payment?.status === 'PENDING' && !waiting) {
      pollUntil.current = Date.now() + POLL_FOR_MS;
      setWaiting(true);
    }
  }, [payment?.status]);

  useEffect(() => {
    if (!waiting) {
      return;
    }
    const timer = setInterval(async () => {
      try {
        const fresh: PaymentView = await load(`/billing/feexpay/payments/${id}`);
        setPayment(fresh, { revalidate: false });
        if (fresh.status !== 'PENDING' || Date.now() > pollUntil.current) {
          setWaiting(false);
        }
      } catch (err) {
        /** next tick **/
      }
    }, POLL_EVERY_MS);
    return () => clearInterval(timer);
  }, [waiting, id]);

  useEffect(() => {
    if (payment?.status === 'SUCCESSFUL') {
      mutate('/user/self');
      mutate('/user/subscription');
    }
  }, [payment?.status]);

  const pay = useCallback(async () => {
    if (!payment) {
      return;
    }
    setSending(true);
    try {
      const response = await fetch(`/billing/feexpay/payments/${payment.id}/pay`, {
        method: 'POST',
        body: JSON.stringify(
          tab === 'card'
            ? { method: 'card', phoneNumber: phone, city, country: cardCountry, zip: zip || undefined }
            : { method: channelId, phoneNumber: phone, ...(channel?.otp ? { otp } : {}) }
        ),
      });
      const result = await response.json();
      if (!response.ok) {
        toast.show(
          result?.code === 'FEEXPAY_UNREACHABLE'
            ? t('feexpay_unreachable', 'The payment service is not answering right now. Try again in a moment.')
            : result?.message === 'Invalid phone number'
            ? t('feexpay_invalid_phone', 'This phone number is not valid')
            : t('feexpay_pay_failed', 'The payment could not be started. Check the details and try again.'),
          'warning'
        );
        setSending(false);
        return;
      }
      const view = result as PaymentView;
      // a new attempt can live on a new payment
      if (view.id !== payment.id) {
        router.replace(`/billing/pay/${view.id}`);
      }
      if (view.redirectUrl) {
        window.location.href = view.redirectUrl;
        return;
      }
      setPayment(view, { revalidate: false });
      if (view.status === 'PENDING') {
        pollUntil.current = Date.now() + POLL_FOR_MS;
        setWaiting(true);
      }
    } catch (err) {
      toast.show(
        t('feexpay_pay_failed', 'The payment could not be started. Check the details and try again.'),
        'warning'
      );
    }
    setSending(false);
  }, [payment, tab, phone, city, cardCountry, zip, channelId, channel, otp]);

  if (error) {
    return (
      <div className="flex flex-col items-center gap-[12px] p-[40px] text-center">
        <div className="text-[18px]">{t('feexpay_payment_not_found', 'This payment does not exist')}</div>
        <Link href="/billing" className="underline">
          {t('feexpay_back_to_plans', 'Back to plans')}
        </Link>
      </div>
    );
  }

  if (!payment || !channels) {
    return <LoadingComponent />;
  }

  const planName = t(`plan_name_${payment.tier}`, pricing[payment.tier]?.name || payment.tier);
  const periodLabel =
    payment.period === 'YEARLY'
      ? t('feexpay_one_year', '1 year')
      : t('feexpay_one_month', '1 month');

  const summary = (
    <div className="flex items-center justify-between gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColor px-[20px] py-[16px]">
      <div className="flex flex-col">
        <div className="text-[16px] font-[600]">Tamtam {planName}</div>
        <div className="text-[14px] text-textItemBlur">{periodLabel}</div>
      </div>
      <div className="text-[22px] font-[600]">{formatFcfa(payment.amount)}</div>
    </div>
  );

  if (payment.status === 'SUCCESSFUL') {
    return (
      <Frame title={t('feexpay_paid_title', 'Payment received')}>
        {summary}
        <div className="text-[15px]">
          {payment.periodEnd
            ? t('feexpay_paid_until', 'Your subscription is paid until {{date}}.', {
                date: dayjs(payment.periodEnd).format('DD/MM/YYYY'),
                interpolation: { escapeValue: false },
              })
            : t('feexpay_paid', 'Your subscription is active.')}
        </div>
        <Link
          href="/launches"
          className="h-[44px] rounded-[8px] bg-btnPrimary text-white text-[15px] font-[600] flex items-center justify-center"
        >
          {t('feexpay_go_to_app', 'Continue')}
        </Link>
      </Frame>
    );
  }

  if (payment.status === 'PENDING' && waiting) {
    const isRedirect = payment.method === 'card' || channel?.redirect;
    return (
      <Frame title={t('feexpay_waiting_title', 'Waiting for your payment')}>
        {summary}
        <div className="flex items-center gap-[12px] text-[15px]">
          <ReactLoading type="spin" color="currentColor" width={20} height={20} />
          <div>
            {isRedirect
              ? t('feexpay_waiting_redirect', 'We are checking your payment, this can take a few seconds.')
              : t(
                  'feexpay_waiting_phone',
                  'A payment request was sent to your phone: confirm it with your Mobile Money PIN code.'
                )}
          </div>
        </div>
      </Frame>
    );
  }

  return (
    <Frame title={t('feexpay_pay_title', 'Pay your subscription')}>
      {summary}

      {payment.status === 'FAILED' && (
        <div className="rounded-[8px] bg-red-600/10 border border-red-600/30 text-red-500 px-[14px] py-[10px] text-[14px]">
          {t('feexpay_failed', 'The payment did not go through. You can try again, with the same number or another one.')}
        </div>
      )}
      {payment.status === 'PENDING' && !waiting && (
        <div className="rounded-[8px] bg-[#FFAC30]/10 border border-[#FFAC30]/30 px-[14px] py-[10px] text-[14px]">
          {t('feexpay_still_pending', 'The payment is still waiting for confirmation. If you did not receive anything, try again.')}
        </div>
      )}

      <div className="flex p-[4px] border border-newTableBorder rounded-[8px] text-[14px] font-[500] select-none">
        {(['momo', 'card'] as const).map((value) => (
          <div
            key={value}
            onClick={() => setTab(value)}
            className={clsx(
              'flex-1 h-[36px] rounded-[6px] flex items-center justify-center',
              tab === value ? 'bg-boxFocused text-textItemFocused' : 'cursor-pointer'
            )}
          >
            {value === 'momo' ? t('feexpay_mobile_money', 'Mobile Money') : t('feexpay_card', 'Bank card')}
          </div>
        ))}
      </div>

      {tab === 'momo' ? (
        <div className="flex flex-col gap-[14px]">
          <Field label={t('feexpay_country', 'Country')}>
            <select className={inputClass} value={country} onChange={(e) => setCountry(e.target.value)}>
              {countries.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('feexpay_operator', 'Operator')}>
            <div className="grid grid-cols-2 gap-[8px] mobile:grid-cols-1">
              {countryChannels.map((c) => (
                <div
                  key={c.id}
                  onClick={() => setChannelId(c.id)}
                  className={clsx(
                    'h-[44px] px-[12px] rounded-[8px] border flex items-center text-[15px] cursor-pointer',
                    c.id === channelId ? 'border-btnPrimary bg-btnPrimary/10' : 'border-newTableBorder'
                  )}
                >
                  {c.name}
                </div>
              ))}
            </div>
          </Field>
          <Field label={t('feexpay_phone', 'Mobile Money number')}>
            <div className="flex items-center gap-[8px]">
              <div className="h-[44px] px-[12px] rounded-[8px] border border-newTableBorder flex items-center text-[15px] text-textItemBlur">
                +{channel?.dialCode}
              </div>
              <input
                className={inputClass}
                inputMode="tel"
                autoComplete="tel-national"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01 66 00 00 00"
              />
            </div>
          </Field>
          {channel?.otp && (
            <Field
              label={t('feexpay_otp', 'Payment code')}
              hint={
                channel.otpHint
                  ? t('feexpay_otp_hint', 'Dial {{code}} on your phone to get the code, then enter it here.', {
                      code: channel.otpHint.replace('{amount}', String(payment.amount)),
                      interpolation: { escapeValue: false },
                    })
                  : t('feexpay_otp_hint_app', 'Create the payment code in your {{name}} app, then enter it here.', {
                      name: channel.name,
                      interpolation: { escapeValue: false },
                    })
              }
            >
              <input className={inputClass} inputMode="numeric" value={otp} onChange={(e) => setOtp(e.target.value)} />
            </Field>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-[14px]">
          <div className="text-[14px] text-textItemBlur">
            {t(
              'feexpay_card_info',
              'You will enter your card on the secure FeexPay page (Visa, Mastercard, 3-D Secure). Card fees are added to the amount.'
            )}
          </div>
          <Field label={t('feexpay_card_phone', 'Phone number')}>
            <input className={inputClass} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+229 01 66 00 00 00" />
          </Field>
          <div className="grid grid-cols-2 gap-[12px] mobile:grid-cols-1">
            <Field label={t('feexpay_city', 'City')}>
              <input className={inputClass} autoComplete="address-level2" value={city} onChange={(e) => setCity(e.target.value)} />
            </Field>
            <Field label={t('feexpay_country', 'Country')}>
              <select className={inputClass} value={cardCountry} onChange={(e) => setCardCountry(e.target.value)}>
                {CARD_COUNTRIES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label={t('feexpay_zip', 'Postal code (optional)')}>
            <input className={inputClass} autoComplete="postal-code" value={zip} onChange={(e) => setZip(e.target.value)} />
          </Field>
        </div>
      )}

      <button
        type="button"
        disabled={
          sending ||
          !phone ||
          (tab === 'momo' && !!channel?.otp && !otp) ||
          (tab === 'card' && !city)
        }
        onClick={pay}
        className="h-[48px] rounded-[8px] bg-btnPrimary text-white text-[16px] font-[600] flex items-center justify-center disabled:opacity-50"
      >
        {sending ? (
          <ReactLoading type="spin" color="currentColor" width={20} height={20} />
        ) : (
          t('feexpay_pay_amount', 'Pay {{amount}}', {
            amount: formatFcfa(payment.amount),
            interpolation: { escapeValue: false },
          })
        )}
      </button>
      <Link href="/billing" className="text-center text-[14px] text-textItemBlur underline">
        {t('feexpay_change_plan', 'Change plan')}
      </Link>
    </Frame>
  );
};

const Frame: FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="w-full max-w-[520px] mx-auto flex flex-col gap-[18px] rounded-[12px] border border-newTableBorder bg-newBgColorInner shadow-previewShadow p-[24px] mobile:p-[16px]">
    <div className="text-[20px] font-[600]">{title}</div>
    {children}
  </div>
);

const Field: FC<{ label: string; hint?: string; children: React.ReactNode }> = ({
  label,
  hint,
  children,
}) => (
  <label className="flex flex-col gap-[6px]">
    <span className="text-[14px] font-[500]">{label}</span>
    {children}
    {!!hint && <span className="text-[13px] text-textItemBlur">{hint}</span>}
  </label>
);
