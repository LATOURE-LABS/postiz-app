// The Mobile Money channels of the FeexPay API v2, one payin endpoint each:
// POST /api/transactions/public/requesttopay/{id}. Taken from the FeexPay
// documentation (https://docs.feexpay.me, sections Payin and Sandbox).
//
// - otp: the customer must create a one-time code on their phone before the
//   request, the code goes in the `otp` field. `otpHint` says how.
// - redirect: the response carries a payment_url the customer must open
//   (Wave, Orange and Djamo in Côte d'Ivoire). Any channel answering with a
//   payment_url is redirected anyway, this only tells the UI what to expect.
// - currency: what the channel is charged in. XAF and XOF are both pegged to
//   the euro at the same rate, so a price in XOF is the same number in XAF.
//
// Not offered: B-MO (two-step OTP flow) and the Nigerian bank channels (NGN).

export interface FeexpayChannel {
  id: string;
  country: string;
  countryName: string;
  name: string;
  // the international prefix the number starts with
  dialCode: string;
  currency: 'XOF' | 'XAF';
  otp?: boolean;
  otpHint?: string;
  redirect?: boolean;
}

export const FEEXPAY_CHANNELS: FeexpayChannel[] = [
  // Bénin
  { id: 'mtn', country: 'BJ', countryName: 'Bénin', name: 'MTN Mobile Money', dialCode: '229', currency: 'XOF' },
  { id: 'moov', country: 'BJ', countryName: 'Bénin', name: 'Moov Money', dialCode: '229', currency: 'XOF' },
  { id: 'celtiis_bj', country: 'BJ', countryName: 'Bénin', name: 'Celtiis Cash', dialCode: '229', currency: 'XOF' },
  { id: 'coris', country: 'BJ', countryName: 'Bénin', name: 'Coris Money', dialCode: '229', currency: 'XOF' },
  // Côte d'Ivoire
  { id: 'mtn_ci', country: 'CI', countryName: "Côte d'Ivoire", name: 'MTN Mobile Money', dialCode: '225', currency: 'XOF' },
  { id: 'moov_ci', country: 'CI', countryName: "Côte d'Ivoire", name: 'Moov Money', dialCode: '225', currency: 'XOF' },
  { id: 'orange_ci', country: 'CI', countryName: "Côte d'Ivoire", name: 'Orange Money', dialCode: '225', currency: 'XOF', redirect: true },
  { id: 'wave_ci', country: 'CI', countryName: "Côte d'Ivoire", name: 'Wave', dialCode: '225', currency: 'XOF', redirect: true },
  { id: 'djamo_ci', country: 'CI', countryName: "Côte d'Ivoire", name: 'Djamo', dialCode: '225', currency: 'XOF', redirect: true },
  // Sénégal
  { id: 'orange_sn', country: 'SN', countryName: 'Sénégal', name: 'Orange Money', dialCode: '221', currency: 'XOF', otp: true, otpHint: '#144#391#' },
  { id: 'wave_sn', country: 'SN', countryName: 'Sénégal', name: 'Wave', dialCode: '221', currency: 'XOF' },
  { id: 'free_sn', country: 'SN', countryName: 'Sénégal', name: 'Free Money', dialCode: '221', currency: 'XOF' },
  // Togo
  { id: 'togocom_tg', country: 'TG', countryName: 'Togo', name: 'T-Money (Togocom)', dialCode: '228', currency: 'XOF' },
  { id: 'moov_tg', country: 'TG', countryName: 'Togo', name: 'Flooz (Moov)', dialCode: '228', currency: 'XOF' },
  // Burkina Faso
  { id: 'moov_bf', country: 'BF', countryName: 'Burkina Faso', name: 'Moov Money', dialCode: '226', currency: 'XOF' },
  { id: 'orange_bf', country: 'BF', countryName: 'Burkina Faso', name: 'Orange Money', dialCode: '226', currency: 'XOF', otp: true, otpHint: '#144*4*6*{amount}#' },
  { id: 'wave_bf', country: 'BF', countryName: 'Burkina Faso', name: 'Wave', dialCode: '226', currency: 'XOF', otp: true },
  // Congo-Brazzaville
  { id: 'mtn_cg', country: 'CG', countryName: 'Congo-Brazzaville', name: 'MTN Mobile Money', dialCode: '242', currency: 'XAF' },
];

export const findFeexpayChannel = (id: string) =>
  FEEXPAY_CHANNELS.find((c) => c.id === id);

// A number as FeexPay wants it: digits only, starting with the country code.
// Accepts "+229 01 66 00 00 00", "0166000000" (local) or "2290166000000".
export const normalizeFeexpayPhone = (channel: FeexpayChannel, input: string) => {
  const digits = (input || '').replace(/\D/g, '');
  if (!digits) {
    return '';
  }
  return digits.startsWith(channel.dialCode) ? digits : channel.dialCode + digits;
};
