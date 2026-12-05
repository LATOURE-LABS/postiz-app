import { brandName, sourceCodeUrl } from '@gitroom/helpers/utils/brand';

// Publisher details shown on the legal pages, read from the server
// environment at request time (the pages render on the server). An empty
// value leaves its line out of the pages.
export const legalInfo = () => {
  const product = brandName();
  return {
    product,
    // who publishes the service, the product name when it is not set
    publisher: process.env.LEGAL_PUBLISHER || product,
    hasPublisher: !!process.env.LEGAL_PUBLISHER,
    operator: process.env.LEGAL_OPERATOR || '',
    legalForm: {
      fr: process.env.LEGAL_FORM_FR || '',
      en: process.env.LEGAL_FORM_EN || '',
    },
    // company register number, and its name (e.g. a trade register)
    registration: process.env.LEGAL_REGISTRATION || '',
    registrationLabel: process.env.LEGAL_REGISTRATION_LABEL || '',
    // tax identification number, and its name
    taxId: process.env.LEGAL_TAX_ID || '',
    taxIdLabel: process.env.LEGAL_TAX_ID_LABEL || '',
    address: process.env.LEGAL_ADDRESS || '',
    email: process.env.LEGAL_EMAIL || '',
    phone: process.env.LEGAL_PHONE || '',
    website: process.env.LEGAL_WEBSITE || '',
    // the commercial court in charge of disputes and of the register
    courtCity: process.env.LEGAL_COURT_CITY || '',
    sourceCode: sourceCodeUrl(),
    // the company running the production servers
    serverHost: process.env.LEGAL_SERVER_HOST || '',
    // the free trial of new organizations (TRIAL_DAYS of the backend)
    trialDays: parseInt(process.env.TRIAL_DAYS || '', 10) || 14,
    updatedAt: '2026-12-05',
  };
};

export type LegalLang = 'fr' | 'en';
