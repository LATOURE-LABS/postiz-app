// This install ships in French and English: French first, so it is what a browser
// asking for neither language gets. The other locales stay in the repository
// to keep upstream merges simple, they are just not offered.
export const fallbackLng = 'fr';
export const languages = [fallbackLng, 'en'];

export const defaultNS = 'translation';
export const cookieName = 'i18next';
export const headerName = 'x-i18next-current-language';
