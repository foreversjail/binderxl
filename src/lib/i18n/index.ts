import { useEffect, useState } from 'react';
import { useScrivStore } from '../../store/useScrivStore';
import { AppLocale, LanguagePreference } from '../../types/scrivener';
import { AppMessages, MESSAGES } from './messages';

export type { AppMessages };
export { MESSAGES };

export interface NavigatorLocaleSource {
  language?: string;
  languages?: readonly string[];
}

/**
 * Resolves the device/OS primary language:
 * - If the user's primary device language starts with `'ko'` (e.g. `'ko'`, `'ko-KR'`, `'ko_KR'`),
 *   returns `'ko'` (Korean).
 * - For ALL other device languages (`'en-US'`, `'ja-JP'`, `'zh-CN'`, `'fr-FR'`, etc.),
 *   returns `'en'` (English).
 */
export function detectDeviceLocale(
  nav?: NavigatorLocaleSource | null
): AppLocale {
  const source =
    nav !== undefined
      ? nav
      : typeof navigator !== 'undefined'
        ? navigator
        : null;

  let primary = '';

  if (source?.languages && source.languages.length > 0) {
    const firstValid = source.languages.find(
      (tag) => typeof tag === 'string' && tag.trim().length > 0
    );
    if (firstValid) {
      primary = firstValid.trim();
    }
  }

  if (!primary && typeof source?.language === 'string' && source.language.trim()) {
    primary = source.language.trim();
  }

  if (!primary && nav === undefined && !source && typeof Intl !== 'undefined') {
    try {
      const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;
      if (intlLocale) {
        primary = intlLocale.trim();
      }
    } catch {
      // Ignore Intl resolution fallback errors
    }
  }

  if (/^ko(?:$|[-_])/i.test(primary)) {
    return 'ko';
  }
  return 'en';
}

export function resolveAppLocale(
  preference: LanguagePreference = 'system',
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
  const [, setDeviceLangRevision] = useState(0);

  useEffect(() => {
    if (languagePreference !== 'system' || typeof window === 'undefined') {
      return;
    }
    const onLanguageChange = () => {
      setDeviceLangRevision((rev) => rev + 1);
    };
    window.addEventListener('languagechange', onLanguageChange);
    return () => window.removeEventListener('languagechange', onLanguageChange);
  }, [languagePreference]);

  const locale = resolveAppLocale(languagePreference);
  return {
    locale,
    languagePreference,
    t: MESSAGES[locale],
  };
}
