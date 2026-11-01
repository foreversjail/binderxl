import { act } from 'react';
import { createRoot } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { SettingsModal } from '../../../components/SettingsModal';
import {
  getPreviousMobilePane,
  handleSystemBackStep,
} from '../../../hooks/useAndroidBackNavigation';
import { loadCachedProject, loadDirtySyncQueueFromDb } from '../../db';
import {
  clearGoogleAuthSession,
  demoDriveFetch,
  GoogleDriveApiClient,
  loadSavedGoogleClientId,
} from '../../drive';
import { decodeRtfToPlainText } from '../rtfCodec';
import { useScrivStore } from '../../../store/useScrivStore';
import { useThemeStudioStore } from '../../../store/useThemeStudioStore';
import { applyThemeCssVariables } from '../../../utils/themeCssVars';

// Enable React 18 act() environment flag for clean DOM testing
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('Step 6: Unified Settings Modal, Android Back UX, Emergency Flush & Tauri v2 Config', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    clearGoogleAuthSession();
    useThemeStudioStore.getState().applyPreset('builtin-ulysses-light');
    await useScrivStore.getState().resetToMockProject();
  });

  describe('1. Unified 3-Tab Settings Modal ([테마 & 조판], [에디터 & 집필], [동기화 & 계정])', () => {
    it('renders all 3 tabs and connects presets, dark dropdown contrast, typography, writing switches, counter radios & sync controls', async () => {
      useScrivStore.getState().setSettingsOpen(true);

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);

      await act(async () => {
        root.render(<SettingsModal />);
      });

      // Verify 3 tabs exist
      const tabs = Array.from(container.querySelectorAll('[role="tab"]')).map(
        (el) => el.textContent?.trim()
      );
      expect(tabs).toEqual(['테마 & 조판', '에디터 & 집필', '동기화 & 계정']);

      // Tab 1: [테마 & 조판] (active by default)
      const presetSelect = container.querySelector(
        'select[aria-label="프리셋 선택"]'
      ) as HTMLSelectElement | null;
      expect(presetSelect).not.toBeNull();
      const presetOptionLabels = Array.from(
        presetSelect!.querySelectorAll('option')
      ).map((opt) => opt.textContent?.trim());
      expect(presetOptionLabels).toEqual(['라이트 테마', '다크 테마']);
      expect(presetOptionLabels.join(' ')).not.toMatch(/ulysses|율리시스/i);
      expect(container.textContent).toContain('새 프리셋으로 저장');
      expect(container.textContent).toContain('현재 프리셋 삭제');
      expect(container.textContent).toContain(
        '+ 커스텀 폰트(.ttf, .otf) 불러오기'
      );
      expect(
        container.querySelector('[data-testid="typography-mini-preview"]')
      ).not.toBeNull();

      // Switch to Dark Theme and verify dropdown & option contrast (no white-on-white!)
      await act(async () => {
        useThemeStudioStore.getState().applyPreset('builtin-ulysses-dark');
        applyThemeCssVariables(
          useThemeStudioStore.getState().activeConfig,
          useThemeStudioStore.getState().customFonts
        );
      });
      expect(document.documentElement.style.colorScheme).toBe('dark');
      expect(presetSelect!.style.colorScheme).toBe('dark');
      expect(presetSelect!.style.backgroundColor).toBe('rgb(27, 28, 31)');
      expect(presetSelect!.style.color).toBe('rgb(226, 228, 233)');
      for (const opt of Array.from(presetSelect!.querySelectorAll('option'))) {
        expect((opt as HTMLOptionElement).style.backgroundColor).toBe(
          'rgb(27, 28, 31)'
        );
        expect((opt as HTMLOptionElement).style.color).toBe(
          'rgb(226, 228, 233)'
        );
      }

      // Save a custom preset and delete it via UI
      const presetInput = container.querySelector(
        'input[aria-label="새 프리셋 이름"]'
      ) as HTMLInputElement;
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value'
        )?.set;
        setter?.call(presetInput, '테스트 집필 프리셋');
        presetInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const savePresetForm = presetInput.closest('form')!;
      await act(async () => {
        savePresetForm.dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true })
        );
      });
      expect(
        useThemeStudioStore
          .getState()
          .customPresets.some((p) => p.name === '테스트 집필 프리셋')
      ).toBe(true);

      // Switch to Tab 2: [에디터 & 집필]
      const tabButtons = container.querySelectorAll('[role="tab"]');
      await act(async () => {
        (tabButtons[1] as HTMLButtonElement).click();
      });
      expect(container.textContent).toContain('스마트 구두점 자동 변환');
      expect(container.textContent).toContain(
        '... -> …, -- -> ―, 따옴표 자동 변환'
      );
      expect(container.textContent).toContain('타자기 스크롤 모드');
      expect(container.textContent).toContain('문단 포커스 모드');
      expect(
        container.querySelector('[data-testid="autosave-settings-section"]')
      ).toBeNull();

      // Counter Radio Buttons
      const radios = container.querySelectorAll(
        'input[type="radio"][name="counter-mode"]'
      );
      expect(radios).toHaveLength(3);
      await act(async () => {
        (radios[2] as HTMLInputElement).click();
      });
      expect(useScrivStore.getState().settings.counterMode).toBe('words');

      // Switch to Tab 3: [동기화 & 계정]
      await act(async () => {
        (tabButtons[2] as HTMLButtonElement).click();
      });
      expect(
        container.querySelector('[data-testid="autosave-settings-section"]')
      ).not.toBeNull();
      expect(container.textContent).toContain('지금 즉시 동기화');
      expect(container.textContent).toContain('오프라인 캐시 초기화');
      expect(container.textContent).toContain('Google 계정으로 계속하기');
      expect(container.textContent).not.toContain('Google OAuth Client ID 설정');
      expect(container.textContent).toContain('로그아웃');

      await act(async () => {
        root.unmount();
      });
      container.remove();
    });
  });

  describe('2. Android Back Button & Gesture Navigation ([에디터(3단) -> 문서 목록(2단) -> 바인더(1단)])', () => {
    it('steps backward from overlays -> Editor (3단) -> Sheet List (2단) -> Binder (1단) before allowing app exit', () => {
      expect(getPreviousMobilePane('editor')).toBe('sheets');
      expect(getPreviousMobilePane('sheets')).toBe('library');
      expect(getPreviousMobilePane('library')).toBeNull();

      // Start at Editor (3단) with Settings modal open
      useScrivStore.getState().setMobilePane('editor');
      useScrivStore.getState().setSettingsOpen(true);

      // 1st Back: closes Settings modal, stays on Editor (3단)
      expect(handleSystemBackStep()).toBe(true);
      expect(useScrivStore.getState().isSettingsOpen).toBe(false);
      expect(useScrivStore.getState().activeMobilePane).toBe('editor');

      // 2nd Back: steps from Editor (3단) -> Sheet List (2단)
      expect(handleSystemBackStep()).toBe(true);
      expect(useScrivStore.getState().activeMobilePane).toBe('sheets');

      // 3rd Back: steps from Sheet List (2단) -> Binder (1단)
      expect(handleSystemBackStep()).toBe(true);
      expect(useScrivStore.getState().activeMobilePane).toBe('library');

      // 4th Back at Binder (1단) root: returns false so Android OS can exit normally
      expect(handleSystemBackStep()).toBe(false);
    });
  });

  describe('3. Emergency Local IndexedDB Flush & Sync/Account Controls', () => {
    it('immediately flushes unsynced manuscript edits to IndexedDB on app close before debounce fires', async () => {
      const sheetId = useScrivStore.getState().selectedSheetId!;
      useScrivStore.getState().setNetworkOnline(false);

      const unsyncedText =
        '앱 종료 직전 아직 클라우드에 올라가지 않은 소중한 원고 문장입니다.';
      useScrivStore.getState().updateSheetContent(sheetId, unsyncedText);

      // Simulate app closing immediately (`beforeunload` / `pagehide` / `visibilitychange`)
      await useScrivStore.getState().flushToLocalIndexedDbNow();

      const cached = await loadCachedProject('project:demo-proj-voyage');
      expect(cached?.documents[sheetId].content).toBe(unsyncedText);

      const dirtyQueue = await loadDirtySyncQueueFromDb(
        'project:demo-proj-voyage'
      );
      expect(dirtyQueue.some((q) => q.key === `${sheetId}:content`)).toBe(true);
    });

    it('supports manual [지금 즉시 동기화], [오프라인 캐시 초기화], and persistent Google OAuth Client ID', async () => {
      // Save Google OAuth Client ID
      useScrivStore
        .getState()
        .setOAuthClientId('  998877-myclient.apps.googleusercontent.com  ');
      expect(useScrivStore.getState().oauthClientId).toBe(
        '998877-myclient.apps.googleusercontent.com'
      );
      expect(loadSavedGoogleClientId()).toBe(
        '998877-myclient.apps.googleusercontent.com'
      );

      // Edit sheet & click [지금 즉시 동기화] without waiting debounce
      const sheetId = useScrivStore.getState().selectedSheetId!;
      useScrivStore
        .getState()
        .updateSheetContent(sheetId, '수동 즉시 동기화 테스트 문장');
      expect(useScrivStore.getState().driveStatus.dirtyCount).toBeGreaterThan(0);

      await useScrivStore.getState().syncNow();
      expect(useScrivStore.getState().driveStatus.dirtyCount).toBe(0);
      expect(useScrivStore.getState().driveStatus.syncState).toBe('synced');

      const client = new GoogleDriveApiClient({
        getAccessToken: async () => 'demo-token',
        fetchImpl: demoDriveFetch,
      });
      const fileId =
        useScrivStore.getState().driveMapping!.dataFoldersByUuid[sheetId]
          .contentFileId!;
      expect(decodeRtfToPlainText(await client.downloadFileText(fileId))).toBe(
        '수동 즉시 동기화 테스트 문장'
      );

      // Click [오프라인 캐시 초기화]
      await useScrivStore.getState().clearOfflineCache();
      const clearedSnap = await loadCachedProject('project:demo-proj-voyage');
      expect(clearedSnap).toBeUndefined();
    });
  });

  describe('4. Tauri v2 Configuration & Capabilities Integrity', () => {
    it('configures com.scrivener.ulysses.editor bundle ID, icons, CSP, and Internet + File System capabilities', () => {
      const rootDir = path.resolve(__dirname, '../../../../');
      const tauriConfRaw = fs.readFileSync(
        path.join(rootDir, 'src-tauri/tauri.conf.json'),
        'utf-8'
      );
      const tauriConf = JSON.parse(tauriConfRaw) as {
        productName: string;
        identifier: string;
        app: { security: { csp: string } };
        bundle: { icon: string[]; android?: { minSdkVersion: number } };
      };

      expect(tauriConf.productName).toBe('ScrivApp');
      expect(tauriConf.identifier).toBe('com.scrivener.ulysses.editor');
      expect(tauriConf.app.security.csp).toContain('https://www.googleapis.com');
      expect(tauriConf.app.security.csp).toContain('https://accounts.google.com');
      expect(tauriConf.bundle.android?.minSdkVersion).toBeGreaterThanOrEqual(24);

      for (const relIcon of tauriConf.bundle.icon) {
        const iconFullPath = path.join(rootDir, 'src-tauri', relIcon);
        expect(fs.existsSync(iconFullPath)).toBe(true);
      }

      const capRaw = fs.readFileSync(
        path.join(rootDir, 'src-tauri/capabilities/default.json'),
        'utf-8'
      );
      const cap = JSON.parse(capRaw) as {
        platforms: string[];
        permissions: Array<string | { identifier: string; allow?: Array<{ url: string }> }>;
      };

      expect(cap.platforms).toContain('windows');
      expect(cap.platforms).toContain('android');
      expect(cap.permissions).toContain('fs:default');

      const httpPerm = cap.permissions.find(
        (p): p is { identifier: string; allow: Array<{ url: string }> } =>
          typeof p === 'object' && p !== null && p.identifier === 'http:default'
      );
      expect(httpPerm).toBeDefined();
      expect(
        httpPerm?.allow.some((u) => u.url.includes('googleapis.com'))
      ).toBe(true);
    });
  });
});
