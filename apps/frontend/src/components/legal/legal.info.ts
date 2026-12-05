// Publisher details shown on the legal pages (from latourelabs.com/mentions-legales)
export const legalInfo = {
  product: 'Tamtam',
  publisher: 'Latoure Labs',
  operator: 'Nazaire ADJAKOUN',
  legalForm: { fr: 'Entreprise individuelle', en: 'Sole proprietorship' },
  rccm: 'RB/ABC/24 A 106874',
  ifu: '0202276398072',
  address: 'Godomey, Abomey-Calavi, Bénin',
  email: 'contact@latoure.net',
  phone: '+229 01 68 57 08 88',
  website: 'https://latourelabs.com',
  sourceCode: 'https://github.com/LATOURE-LABS/postiz-app',
  // the company running the production servers, read at request time (the
  // pages render on the server): LEGAL_SERVER_HOST in the deploy .env
  serverHost: () => process.env.LEGAL_SERVER_HOST || '',
  // the free trial of new organizations (TRIAL_DAYS of the backend)
  trialDays: () => parseInt(process.env.TRIAL_DAYS || '', 10) || 14,
  updatedAt: '2026-12-05',
};

export type LegalLang = 'fr' | 'en';
