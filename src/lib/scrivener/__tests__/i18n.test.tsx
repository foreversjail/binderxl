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
import { useThemeStudioStore } from '../../../store/useThemeStudioStore';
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
    expect(container.textContent).toContain('Binder');
    const addMenuBtn = container.querySelector(
      '[data-testid="sheet-list-add-menu-btn"]'
    ) as HTMLButtonElement | null;
    expect(addMenuBtn).not.toBeNull();
    await act(async () => {
      addMenuBtn!.click();
    });
    expect(container.textContent).toContain('New Text');
    expect(container.textContent).toContain('New Folder');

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
      'Open Project · Select Storage'
    );
    expect(container.textContent).toContain('Connect Google Drive');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('shows Pretendard + 6 English fonts (hiding other Korean fonts) when English is active, and shows only the 7 Korean fonts (hiding English fonts) when Korean is active', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    useScrivStore.getState().updateSettings({ language: 'en' });
    useScrivStore.getState().setSettingsOpen(true);

    await act(async () => {
      root.render(<SettingsModal />);
    });

    const getVisibleFontIds = () =>
      Array.from(
        container.querySelectorAll('[data-testid="builtin-font-grid"] [data-font-id]')
      ).map((el) => el.getAttribute('data-font-id'));

    const getVisibleFontLabels = () =>
      Array.from(
        container.querySelectorAll('[data-testid="builtin-font-grid"] [data-font-id]')
      ).map((el) => el.textContent?.trim());

    // 1) English active: Pretendard + 6 representative English fonts; other Korean fonts hidden
    expect(getVisibleFontIds()).toEqual([
      'pretendard',
      'inter',
      'open-sans',
      'lora',
      'merriweather',
      'libre-baskerville',
      'eb-garamond',
    ]);
    expect(getVisibleFontLabels()).toEqual([
      'Pretendard',
      'Inter',
      'Open Sans',
      'Lora',
      'Merriweather',
      'Libre Baskerville',
      'EB Garamond',
    ]);
    expect(container.textContent).not.toContain('RIDIBatang');
    expect(container.textContent).not.toContain('Nanum Myeongjo');
    expect(container.textContent).not.toContain('Noto Sans KR');
    expect(container.textContent).not.toContain('Noto Serif KR');
    expect(container.textContent).not.toContain('Source Han Sans KR');
    expect(container.textContent).not.toContain('Source Han Serif KR');

    // Selecting an English font updates activeConfig.fontId cleanly
    const loraBtn = container.querySelector(
      '[data-font-id="lora"]'
    ) as HTMLButtonElement;
    await act(async () => {
      loraBtn.click();
    });
    expect(useThemeStudioStore.getState().activeConfig.fontId).toBe('lora');

    // 2) Switch to Korean ('ko'): existing 7 Korean fonts shown; English-only fonts hidden
    await act(async () => {
      useScrivStore.getState().updateSettings({ language: 'ko' });
    });

    expect(getVisibleFontIds()).toEqual([
      'pretendard',
      'ridibatang',
      'nanum-myeongjo',
      'noto-sans-kr',
      'noto-serif-kr',
      'source-han-sans-kr',
      'source-han-serif-kr',
    ]);
    expect(getVisibleFontLabels()).toEqual([
      '프리텐다드 (Pretendard)',
      '리디바탕 (RIDIBatang)',
      '나눔명조 (Nanum Myeongjo)',
      'Noto Sans KR',
      'Noto Serif KR',
      '본고딕 (Source Han Sans KR)',
      '본명조 (Source Han Serif KR)',
    ]);
    expect(container.textContent).not.toContain('Open Sans');
    expect(container.textContent).not.toContain('Merriweather');
    expect(container.textContent).not.toContain('Libre Baskerville');
    expect(container.textContent).not.toContain('EB Garamond');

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
