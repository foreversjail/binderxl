import { useScrivStore } from '../../store/useScrivStore';
import {
  AppLocale,
  detectDeviceLocale,
  LanguagePreference,
  NavigatorLocaleSource,
} from '../../types/scrivener';
import { AppMessages, MESSAGES } from './messages';

export type { AppMessages, NavigatorLocaleSource };
export { detectDeviceLocale, MESSAGES };

export function resolveAppLocale(
  preference?: LanguagePreference | 'system' | null,
  nav?: NavigatorLocaleSource | null
): AppLocale {
  if (preference === 'ko' || preference === 'en') {
    return preference;
  }
  return detectDeviceLocale(nav);
}

export function getIntlLocaleTag(locale: AppLocale): string {
  return locale === 'ko' ? 'ko-KR' : 'en-US';
}

export function useI18n(): {
  locale: AppLocale;
  languagePreference: LanguagePreference;
  t: AppMessages;
} {
  const languagePreference = useScrivStore((s) => s.settings.language);
  const locale = resolveAppLocale(languagePreference);
  return {
    locale,
    languagePreference: locale,
    t: MESSAGES[locale],
  };
}
