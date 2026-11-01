import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsModal } from '../../../components/SettingsModal';
import {
  clearGoogleAuthSession,
  demoDriveFetch,
  GoogleDriveApiClient,
} from '../../drive';
import {
  InMemoryLocalFsBackend,
  LocalFileSystemStorageProvider,
} from '../../storage';
import { EMPTY_SCRIVX_XML } from '../../../data/mockScrivenerProject';
import { decodeRtfToPlainText } from '../rtfCodec';
import {
  DEFAULT_SETTINGS,
  setCustomLocalStorageProviderForTesting,
  useScrivStore,
} from '../../../store/useScrivStore';
import { DEFAULT_AUTO_SAVE_INTERVAL_SEC } from '../../../types/scrivener';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('Configurable Auto-Save / Auto-Sync (100s Default, Second Precision, ON/OFF)', () => {
  beforeEach(async () => {
    vi.useRealTimers();
    window.localStorage.clear();
    clearGoogleAuthSession();
    setCustomLocalStorageProviderForTesting(null);
    useScrivStore.getState().updateSettings(DEFAULT_SETTINGS);
    await useScrivStore.getState().resetToMockProject();
  });

  afterEach(() => {
    vi.useRealTimers();
    setCustomLocalStorageProviderForTesting(null);
  });

  it('defaults to autoSaveEnabled=true and autoSaveIntervalSec=100 (100 seconds)', () => {
    const { settings } = useScrivStore.getState();
    expect(DEFAULT_AUTO_SAVE_INTERVAL_SEC).toBe(100);
    expect(settings.autoSaveEnabled).toBe(true);
    expect(settings.autoSaveIntervalSec).toBe(100);
  });

  it('automatically saves to Google Drive every 100 seconds even during continuous typing', async () => {
    vi.useFakeTimers();

    const store = useScrivStore.getState();
    const sheetId = store.selectedSheetId!;
    const contentFileId =
      store.driveMapping!.dataFoldersByUuid[sheetId].contentFileId!;

    // Type at t = 0s
    store.updateSheetContent(sheetId, '첫 번째 문장 집필 시작');
    expect(useScrivStore.getState().driveStatus.syncState).toBe('pending');

    // Advance 50s and keep typing -> timer must NOT postpone past 100s
    await vi.advanceTimersByTimeAsync(50_000);
    useScrivStore
      .getState()
      .updateSheetContent(sheetId, '50초 시점에서도 쉬지 않고 계속 집필한 원고');
    expect(useScrivStore.getState().driveStatus.syncState).toBe('pending');

    // At t = 99s -> still pending (not saved yet)
    await vi.advanceTimersByTimeAsync(49_000);
    expect(useScrivStore.getState().driveStatus.syncState).toBe('pending');

    // Cross t = 100s -> automatic sync triggers and completes!
    await vi.advanceTimersByTimeAsync(1_000);
    expect(useScrivStore.getState().driveStatus.syncState).toBe('synced');
    expect(useScrivStore.getState().driveStatus.dirtyCount).toBe(0);

    const client = new GoogleDriveApiClient({
      getAccessToken: async () => 'demo-token',
      fetchImpl: demoDriveFetch,
    });
    const uploadedRtf = await client.downloadFileText(contentFileId);
    expect(decodeRtfToPlainText(uploadedRtf)).toBe(
      '50초 시점에서도 쉬지 않고 계속 집필한 원고'
    );
  });

  it('supports custom second intervals and pauses all automatic saves when autoSaveEnabled is OFF', async () => {
    vi.useFakeTimers();

    const store = useScrivStore.getState();
    const sheetId = store.selectedSheetId!;
    const secondSheetId = store.addTextSheet(store.binder[0].uuid, '2장 시트')!;
    await store.flushSyncQueue();

    // 1) Set custom interval = 15 seconds
    useScrivStore.getState().updateSettings({
      autoSaveEnabled: true,
      autoSaveIntervalSec: 15,
    });

    useScrivStore.getState().selectSheet(sheetId);
    useScrivStore.getState().updateSheetContent(sheetId, '15초 주기 테스트 원고');
    expect(useScrivStore.getState().driveStatus.syncState).toBe('pending');

    await vi.advanceTimersByTimeAsync(14_000);
    expect(useScrivStore.getState().driveStatus.syncState).toBe('pending');

    await vi.advanceTimersByTimeAsync(1_000);
    expect(useScrivStore.getState().driveStatus.syncState).toBe('synced');

    // 2) Turn auto-save OFF completely
    useScrivStore.getState().updateSettings({ autoSaveEnabled: false });
    useScrivStore
      .getState()
      .updateSheetContent(sheetId, '자동저장 OFF 상태에서 작성한 원고');
    expect(useScrivStore.getState().driveStatus.syncState).toBe('pending');
    expect(useScrivStore.getState().driveStatus.dirtyCount).toBeGreaterThan(0);

    // Even after 5 minutes (300s) and switching sheets, NO auto-save happens!
    await vi.advanceTimersByTimeAsync(300_000);
    useScrivStore.getState().selectSheet(secondSheetId);
    expect(useScrivStore.getState().driveStatus.syncState).toBe('pending');
    expect(useScrivStore.getState().driveStatus.dirtyCount).toBeGreaterThan(0);

    // Manual syncNow() flushes immediately even when autoSaveEnabled is OFF!
    await useScrivStore.getState().syncNow();
    expect(useScrivStore.getState().driveStatus.syncState).toBe('synced');
    expect(useScrivStore.getState().driveStatus.dirtyCount).toBe(0);
  });

  it('applies auto-save interval and ON/OFF toggle to Local .scriv Folder mode as well', async () => {
    vi.useFakeTimers();

    const fsBackend = new InMemoryLocalFsBackend();
    const projectRoot = 'C:/Manuscripts/MyNovel.scriv';
    fsBackend.seedProject(projectRoot, 'MyNovel.scrivx', EMPTY_SCRIVX_XML, {});
    const localProvider = new LocalFileSystemStorageProvider(fsBackend);
    setCustomLocalStorageProviderForTesting(localProvider);

    await useScrivStore.getState().openLocalFolderByPath(projectRoot);
    const draftId = useScrivStore.getState().binder[0].uuid;

    // Configure 12-second auto-save
    useScrivStore.getState().updateSettings({
      autoSaveEnabled: true,
      autoSaveIntervalSec: 12,
    });

    const sheetId = useScrivStore.getState().addTextSheet(draftId, '로컬 1장')!;
    useScrivStore
      .getState()
      .updateSheetContent(sheetId, '로컬 폴더 12초 자동저장 본문');

    // Before 12s -> pending, content.rtf not flushed yet
    expect(useScrivStore.getState().driveStatus.syncState).toBe('pending');
    expect(
      await fsBackend.exists(
        `${projectRoot}/Files/Data/${sheetId}/content.rtf`
      )
    ).toBe(false);

    // At 12s -> automatically written to local disk!
    await vi.advanceTimersByTimeAsync(12_000);
    expect(useScrivStore.getState().driveStatus.syncState).toBe('synced');
    expect(
      decodeRtfToPlainText(
        await fsBackend.readTextFile(
          `${projectRoot}/Files/Data/${sheetId}/content.rtf`
        )
      )
    ).toBe('로컬 폴더 12초 자동저장 본문');

    // Turn auto-save OFF -> stays pending until manual syncNow()
    useScrivStore.getState().updateSettings({ autoSaveEnabled: false });
    useScrivStore
      .getState()
      .updateSheetContent(sheetId, '수동 저장 전에는 디스크에 쓰지 않음');
    await vi.advanceTimersByTimeAsync(200_000);
    expect(useScrivStore.getState().driveStatus.syncState).toBe('pending');
    expect(
      decodeRtfToPlainText(
        await fsBackend.readTextFile(
          `${projectRoot}/Files/Data/${sheetId}/content.rtf`
        )
      )
    ).toBe('로컬 폴더 12초 자동저장 본문');

    await useScrivStore.getState().syncNow();
    expect(useScrivStore.getState().driveStatus.syncState).toBe('synced');
    expect(
      decodeRtfToPlainText(
        await fsBackend.readTextFile(
          `${projectRoot}/Files/Data/${sheetId}/content.rtf`
        )
      )
    ).toBe('수동 저장 전에는 디스크에 쓰지 않음');
  });

  it('renders auto-save/sync settings ONLY in [동기화 & 계정] tab (not in [에디터 & 집필]) and persists changes', async () => {
    useScrivStore.getState().setSettingsOpen(true);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<SettingsModal />);
    });

    const tabButtons = container.querySelectorAll('[role="tab"]');

    // Tab 1 ([테마 & 조판]): no auto-save section
    expect(
      container.querySelector('[data-testid="autosave-settings-section"]')
    ).toBeNull();

    // Tab 2 ([에디터 & 집필]): auto-save section MUST NOT exist here
    await act(async () => {
      (tabButtons[1] as HTMLButtonElement).click();
    });
    expect(
      container.querySelector('[data-testid="autosave-settings-section"]')
    ).toBeNull();
    expect(
      container.querySelector('input[aria-label="자동 저장 주기 (초)"]')
    ).toBeNull();

    // Switch to Tab 3 ([동기화 & 계정]): auto-save section IS rendered here
    await act(async () => {
      (tabButtons[2] as HTMLButtonElement).click();
    });
    expect(
      container.querySelector('[data-testid="autosave-settings-section"]')
    ).not.toBeNull();

    const secInput = container.querySelector(
      'input[aria-label="자동 저장 주기 (초)"]'
    ) as HTMLInputElement;
    expect(secInput).not.toBeNull();
    expect(secInput.value).toBe('100');
    expect(secInput.disabled).toBe(false);

    // Edit interval to 45 seconds
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;
      setter?.call(secInput, '45');
      secInput.dispatchEvent(new Event('input', { bubbles: true }));
      secInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(useScrivStore.getState().settings.autoSaveIntervalSec).toBe(45);

    // Toggle auto-save OFF
    const switches = Array.from(
      container.querySelectorAll('button[role="switch"]')
    );
    const autoSaveSwitch = switches.find((btn) =>
      btn.textContent?.includes('자동 저장 (자동 동기화)')
    ) as HTMLButtonElement;
    expect(autoSaveSwitch).toBeDefined();
    expect(autoSaveSwitch.getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      autoSaveSwitch.click();
    });

    expect(useScrivStore.getState().settings.autoSaveEnabled).toBe(false);
    expect(autoSaveSwitch.getAttribute('aria-checked')).toBe('false');
    expect(secInput.disabled).toBe(true);

    await act(async () => {
      root.unmount();
    });
    container.remove();

    // Reset in-memory settings and verify hydrateFromStorage restores persisted values
    useScrivStore.setState({ settings: DEFAULT_SETTINGS });
    await useScrivStore.getState().hydrateFromStorage();
    expect(useScrivStore.getState().settings.autoSaveEnabled).toBe(false);
    expect(useScrivStore.getState().settings.autoSaveIntervalSec).toBe(45);
  });
});
