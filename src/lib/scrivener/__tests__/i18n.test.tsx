import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../App';
import { DriveProjectExplorerModal } from '../../../components/DriveProjectExplorerModal';
import { EditorPane } from '../../../components/EditorPane';
import { LibraryPane } from '../../../components/LibraryPane';
import { SettingsModal } from '../../../components/SettingsModal';
import { SheetListPane } from '../../../components/SheetListPane';
import { clearGoogleAuthSession } from '../../drive';
import { detectDeviceLocale, resolveAppLocale } from '../../i18n';
import {
  DEFAULT_SETTINGS,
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

describe('Multi-language i18n (Korean when device is ko*, English for all other languages)', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    clearGoogleAuthSession();
    mockDeviceNavigatorLanguages('ko-KR', ['ko-KR', 'ko']);
    useScrivStore.getState().updateSettings(DEFAULT_SETTINGS);
    await useScrivStore.getState().hydrateFromStorage();
  });

  afterEach(() => {
    mockDeviceNavigatorLanguages('ko-KR', ['ko-KR', 'ko']);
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

    // Manual override takes precedence over device language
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

  it('automatically renders English UI across panes & modals when device language is non-Korean (e.g. ja-JP / en-US)', async () => {
    mockDeviceNavigatorLanguages('ja-JP', ['ja-JP', 'en-US']);
    expect(useScrivStore.getState().settings.language).toBe('system');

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
    const tabLabels = Array.from(container.querySelectorAll('[role="tab"]')).map(
      (el) => el.textContent?.trim()
    );
    expect(tabLabels).toEqual([
      'Theme & Type',
      'Editor & Writing',
      'Sync & Account',
    ]);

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

  it('updates <html lang="..."> on device languagechange event and persists manual language selection in Settings', async () => {
    mockDeviceNavigatorLanguages('en-US', ['en-US']);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<App />);
    });

    expect(document.documentElement.lang).toBe('en');

    // Simulate OS/browser language changing to Korean while preference is 'system'
    await act(async () => {
      mockDeviceNavigatorLanguages('ko-KR', ['ko-KR', 'ko']);
      window.dispatchEvent(new Event('languagechange'));
    });
    expect(document.documentElement.lang).toBe('ko');

    // Open Settings and manually switch language to English via header selector & writing tab radios
    await act(async () => {
      useScrivStore.getState().setSettingsOpen(true);
    });

    const headerSelect = container.querySelector(
      '[data-testid="header-language-select"]'
    ) as HTMLSelectElement;
    expect(headerSelect).not.toBeNull();

    await act(async () => {
      headerSelect.value = 'en';
      headerSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(useScrivStore.getState().settings.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');

    // Switch to 'Editor & Writing' tab and verify language radio group is rendered & can switch to 'ko'
    const tabs = container.querySelectorAll('[role="tab"]');
    await act(async () => {
      (tabs[1] as HTMLButtonElement).click();
    });

    const langRadios = container.querySelectorAll(
      'input[type="radio"][name="app-language"]'
    );
    expect(langRadios).toHaveLength(3);

    // Even if device is 'fr-FR', manual 'ko' keeps Korean UI and persists across hydration
    mockDeviceNavigatorLanguages('fr-FR', ['fr-FR']);
    await act(async () => {
      (langRadios[1] as HTMLInputElement).click();
    });

    expect(useScrivStore.getState().settings.language).toBe('ko');
    expect(document.documentElement.lang).toBe('ko');

    // Verify persistence across store reset + hydrateFromStorage
    await act(async () => {
      useScrivStore.setState({
        settings: { ...DEFAULT_SETTINGS, language: 'system' },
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
