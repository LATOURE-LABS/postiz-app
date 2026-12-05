import i18next from './i18next';
import { defaultNS, fallbackLng, headerName } from './i18n.config';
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
  const lng =
    (await requestLanguage()) || i18next.resolvedLanguage || fallbackLng;
  const namespace = Array.isArray(ns) ? ns[0] : ns;
  // the preload of the server instance is not awaited: the first requests
  // after a start would otherwise render with the default strings
  if (!i18next.hasResourceBundle(lng, namespace || defaultNS)) {
    await i18next.loadLanguages(lng);
  }
  return i18next.getFixedT(lng, namespace, options?.keyPrefix);
}
