import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../App';
import { DriveProjectExplorerModal } from '../../../components/DriveProjectExplorerModal';
import { EditorPane } from '../../../components/EditorPane';
import { LibraryPane } from '../../../components/LibraryPane';
import { SettingsModal } from '../../../components/SettingsModal';
import { SheetListPane } from '../../../components/SheetListPane';
import {
  clearSavedSettingsFromDb,
  EDITOR_SETTINGS_STORAGE_KEY,
} from '../../db';
import { clearGoogleAuthSession } from '../../drive';
import { detectDeviceLocale, resolveAppLocale } from '../../i18n';
import {
  createDefaultSettings,
  useScrivStore,
} from '../../../store/useScrivStore';
import { formatCounter } from '../../../utils/treeUtils';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function mockDeviceNavigatorLanguages(
  language: string,
  languages: readonly string[] = [language]
) {
  Object.defineProperty(window.navigator, 'language', {
    value: language,
    configurable: true,
  });
  Object.defineProperty(window.navigator, 'languages', {
    value: languages,
    configurable: true,
  });
}

describe('Multi-language i18n (Korean / English only, auto-initialized from system language)', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await clearSavedSettingsFromDb();
    clearGoogleAuthSession();
    mockDeviceNavigatorLanguages('ko-KR', ['ko-KR', 'ko']);
    useScrivStore.setState({ settings: createDefaultSettings() });
    await useScrivStore.getState().hydrateFromStorage();
  });

  afterEach(async () => {
    mockDeviceNavigatorLanguages('ko-KR', ['ko-KR', 'ko']);
    await clearSavedSettingsFromDb();
  });

  it('resolves Korean ONLY when primary device language starts with ko, and English for all other languages', () => {
    // Korean variants -> 'ko'
    expect(detectDeviceLocale({ language: 'ko', languages: ['ko'] })).toBe('ko');
    expect(
      detectDeviceLocale({ language: 'ko-KR', languages: ['ko-KR', 'en-US'] })
    ).toBe('ko');
    expect(
      detectDeviceLocale({ language: 'ko_KR', languages: ['ko_KR'] })
    ).toBe('ko');
    expect(
      detectDeviceLocale({ language: 'KO-kr', languages: [] })
    ).toBe('ko');

    // Non-Korean device languages -> 'en' (English)
    expect(
      detectDeviceLocale({ language: 'en-US', languages: ['en-US', 'en'] })
    ).toBe('en');
    expect(
      detectDeviceLocale({ language: 'en-GB', languages: ['en-GB'] })
    ).toBe('en');
    expect(
      detectDeviceLocale({ language: 'ja-JP', languages: ['ja-JP', 'ko-KR'] })
    ).toBe('en');
    expect(
      detectDeviceLocale({ language: 'zh-CN', languages: ['zh-CN'] })
    ).toBe('en');
    expect(
      detectDeviceLocale({ language: 'fr-FR', languages: ['fr-FR'] })
    ).toBe('en');
    expect(
      detectDeviceLocale({ language: 'de-DE', languages: ['de-DE'] })
    ).toBe('en');
    expect(detectDeviceLocale({ language: '', languages: [] })).toBe('en');
    expect(detectDeviceLocale(null)).toBe('en');

    // Direct locale resolution & legacy 'system' fallback
    expect(
      resolveAppLocale('en', { language: 'ko-KR', languages: ['ko-KR'] })
    ).toBe('en');
    expect(
      resolveAppLocale('ko', { language: 'ja-JP', languages: ['ja-JP'] })
    ).toBe('ko');
    expect(
      resolveAppLocale('system', { language: 'es-ES', languages: ['es-ES'] })
    ).toBe('en');
  });

  it('defaults to English on non-Korean systems (and Korean on ko systems) with NO "System Default" option in Settings', async () => {
    // Fresh start on a Japanese/English system -> defaults directly to 'en'
    await clearSavedSettingsFromDb();
    mockDeviceNavigatorLanguages('ja-JP', ['ja-JP', 'en-US']);
    await useScrivStore.getState().hydrateFromStorage();
    expect(useScrivStore.getState().settings.language).toBe('en');

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    useScrivStore.getState().setSettingsOpen(true);
    useScrivStore.getState().setProjectExplorerOpen(true);

    await act(async () => {
      root.render(
        <div>
          <LibraryPane />
          <SheetListPane />
          <EditorPane />
          <SettingsModal />
          <DriveProjectExplorerModal />
        </div>
      );
    });

    // Empty project & binder folders render in English
    expect(container.textContent).toContain('No Project Open');
    expect(container.textContent).toContain('Continue with Google');
    expect(container.textContent).toContain('+ Open .scriv Folder on Device');
    expect(container.textContent).toContain('+ New Text');
    expect(container.textContent).toContain('+ New Folder');
    expect(container.textContent).toContain('No Scrivener Project Open');

    // SettingsModal tabs render in English
    const tabs = container.querySelectorAll('[role="tab"]');
    const tabLabels = Array.from(tabs).map((el) => el.textContent?.trim());
    expect(tabLabels).toEqual([
      'Theme & Type',
      'Editor & Writing',
      'Sync & Account',
    ]);

    // Header language select has ONLY 2 options ('ko', 'en') and defaults to 'en'
    const headerSelect = container.querySelector(
      '[data-testid="header-language-select"]'
    ) as HTMLSelectElement;
    expect(headerSelect).not.toBeNull();
    expect(
      Array.from(headerSelect.options).map((o) => o.value)
    ).toEqual(['ko', 'en']);
    expect(headerSelect.value).toBe('en');

    // Switch to 'Editor & Writing' tab -> ONLY 2 language radios ('ko', 'en'), NO 'system' option
    await act(async () => {
      (tabs[1] as HTMLButtonElement).click();
    });
    const langRadios = Array.from(
      container.querySelectorAll('input[type="radio"][name="app-language"]')
    ) as HTMLInputElement[];
    expect(langRadios.map((r) => r.value)).toEqual(['ko', 'en']);
    expect(langRadios[0].checked).toBe(false);
    expect(langRadios[1].checked).toBe(true);
    expect(container.textContent).not.toMatch(/시스템 기본값|System Default/i);

    // DriveProjectExplorerModal renders in English
    expect(container.textContent).toContain(
      'Open Scrivener Project · Select Storage'
    );
    expect(container.textContent).toContain('Connect Google Drive');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('migrates legacy "system" saved setting and persists manual ko/en selection across hydration', async () => {
    // Legacy saved settings with language: 'system' on a Korean OS -> migrates to 'ko'
    mockDeviceNavigatorLanguages('ko-KR', ['ko-KR']);
    window.localStorage.setItem(
      EDITOR_SETTINGS_STORAGE_KEY,
      JSON.stringify({ counterMode: 'chars', language: 'system' })
    );
    await useScrivStore.getState().hydrateFromStorage();
    expect(useScrivStore.getState().settings.language).toBe('ko');

    // Legacy saved settings with language: 'system' on a French OS -> migrates to 'en'
    mockDeviceNavigatorLanguages('fr-FR', ['fr-FR']);
    window.localStorage.setItem(
      EDITOR_SETTINGS_STORAGE_KEY,
      JSON.stringify({ counterMode: 'chars', language: 'system' })
    );

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<App />);
    });

    expect(useScrivStore.getState().settings.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');

    // Open Settings -> 'Editor & Writing' tab -> click Korean ('ko') radio
    await act(async () => {
      useScrivStore.getState().setSettingsOpen(true);
    });
    const tabs = container.querySelectorAll('[role="tab"]');
    await act(async () => {
      (tabs[1] as HTMLButtonElement).click();
    });

    const langRadios = Array.from(
      container.querySelectorAll('input[type="radio"][name="app-language"]')
    ) as HTMLInputElement[];
    expect(langRadios).toHaveLength(2);
    expect(langRadios[1].checked).toBe(true); // 'en' initially selected

    await act(async () => {
      langRadios[0].click(); // switch to 'ko'
    });

    expect(useScrivStore.getState().settings.language).toBe('ko');
    expect(document.documentElement.lang).toBe('ko');

    // Verify persistence across store reset + hydrateFromStorage even when OS is 'fr-FR'
    await act(async () => {
      useScrivStore.setState({
        settings: { ...createDefaultSettings(), language: 'en' },
      });
      await useScrivStore.getState().hydrateFromStorage();
    });
    expect(useScrivStore.getState().settings.language).toBe('ko');

    // Verify localized counter formatting
    expect(formatCounter('Hello world', 'chars', 'en')).toBe(
      '11 chars (with spaces)'
    );
    expect(formatCounter('Hello world', 'charsNoSpace', 'en')).toBe(
      '10 chars (no spaces)'
    );
    expect(formatCounter('Hello world', 'words', 'en')).toBe('2 words');
    expect(formatCounter('Hello', 'words', 'en')).toBe('1 word');
    expect(formatCounter('안녕 세계', 'chars', 'ko')).toBe('5자 (공백 포함)');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
