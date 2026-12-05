import i18next from './i18next';
import { fallbackLng, headerName } from './i18n.config';
import { headers } from 'next/headers';

// The language of the current request, as the proxy picked it (cookie or
// browser); undefined outside of a request
const requestLanguage = async () => {
  try {
    return (await headers()).get(headerName) || undefined;
  } catch (e) {
    return undefined;
  }
};

export async function getT(ns?: string, options?: any) {
  if (ns && !i18next.hasLoadedNamespace(ns)) {
    await i18next.loadNamespaces(ns);
  }
  return i18next.getFixedT(
    (await requestLanguage()) || i18next.resolvedLanguage || fallbackLng,
    Array.isArray(ns) ? ns[0] : ns,
    options?.keyPrefix
  );
}
