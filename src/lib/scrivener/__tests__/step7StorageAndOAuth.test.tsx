import { act } from 'react';
import { createRoot } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DriveProjectExplorerModal } from '../../../components/DriveProjectExplorerModal';
import { LibraryPane } from '../../../components/LibraryPane';
import { SettingsModal } from '../../../components/SettingsModal';
import {
  EMPTY_PROJECT_NAME,
  INITIAL_MOCK_RAW_FILES,
  INITIAL_MOCK_SCRIVX_XML,
} from '../../../data/mockScrivenerProject';
import {
  clearGoogleAuthSession,
  demoDriveFetch,
  ensureValidAccessToken,
  getBuiltInGoogleOAuthConfig,
  GoogleDriveApiClient,
  isRealGoogleClientIdConfigured,
  loadGoogleAuthSession,
  resetDemoDriveCloud,
  saveGoogleAuthSession,
  saveGoogleOAuthCredentials,
  stopSilentTokenRefresh,
} from '../../drive';
import {
  clearRecentLocalProjects,
  GoogleDriveStorageProvider,
  InMemoryLocalFsBackend,
  loadRecentLocalProjects,
  LocalFileSystemStorageProvider,
  normalizePickedAndroidPath,
} from '../../storage';
import { clearAllOfflineCachesFromDb } from '../../db';
import { decodeRtfToPlainText } from '../rtfCodec';
import {
  setCustomLocalStorageProviderForTesting,
  useScrivStore,
} from '../../../store/useScrivStore';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('Step 7: Unified StorageProvider, Built-in PKCE/DeepLink OAuth & Direct Local .scriv Folder I/O', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    clearGoogleAuthSession();
    stopSilentTokenRefresh();
    clearRecentLocalProjects();
    resetDemoDriveCloud();
    setCustomLocalStorageProviderForTesting(null);
    await useScrivStore.getState().resetToMockProject();
  });

  describe('1. Unified Storage Provider Interface (GoogleDriveStorageProvider & LocalFileSystemStorageProvider)', () => {
    it('implements listProjects, readScrivx, writeScrivx (with rolling 5 backups), readDoc, writeDoc, and deleteDoc on LocalFileSystemStorageProvider', async () => {
      const disk = new InMemoryLocalFsBackend();
      const projectPath = 'C:\\Manuscripts\\LocalNovel.scriv';
      disk.seedProject(
        projectPath,
        'LocalNovel.scrivx',
        INITIAL_MOCK_SCRIVX_XML,
        INITIAL_MOCK_RAW_FILES
      );
      disk.setNextPickedDirectory(projectPath);

      const localProvider = new LocalFileSystemStorageProvider(disk);

      // 1) listProjects invokes directory picker when recent list is empty
      const listed = await localProvider.listProjects();
      expect(listed).toHaveLength(1);
      expect(listed[0].name).toBe('LocalNovel.scriv');
      expect(listed[0].kind).toBe('local');

      // 2) readScrivx
      const scrivx = await localProvider.readScrivx(projectPath);
      expect(scrivx.fileName).toBe('LocalNovel.scrivx');
      expect(scrivx.xmlContent).toContain('<ScrivenerProject');

      // 3) writeScrivx creates _backup_scrivx/ rolling backups and prunes to latest 5
      for (let i = 1; i <= 7; i += 1) {
        const updatedXml = scrivx.xmlContent.replace(
          '제1장. 궤도 엘리베이터의 아침',
          `제1장. 로컬 수정 버전 ${i}`
        );
        const res = await localProvider.writeScrivx(projectPath, updatedXml, {
          createBackup: true,
        });
        expect(res.backupFileName).toMatch(
          /^LocalNovel_backup_\d{8}_\d{6}(?:_\d+)?\.scrivx$/
        );
      }
      const backupEntries = await disk.readDir(
        `${projectPath}\\_backup_scrivx`
      );
      expect(backupEntries).toHaveLength(5);

      // 4) writeDoc & readDoc on a brand-new UUID folder
      const newUuid = 'F9000000-0000-4000-8000-000000000999';
      await localProvider.writeDoc(projectPath, newUuid, {
        contentRtf: '{\\rtf1\\ansi Local Hello}',
        synopsisTxt: '로컬 시놉시스 요약',
        notesRtf: '{\\rtf1\\ansi Local Notes}',
      });

      const readBack = await localProvider.readDoc(projectPath, newUuid);
      expect(readBack.contentRtf).toContain('Local Hello');
      expect(readBack.synopsisTxt).toBe('로컬 시놉시스 요약');
      expect(readBack.notesRtf).toContain('Local Notes');

      // 5) deleteDoc permanently deletes Files/Data/[UUID]
      expect(
        await disk.exists(`${projectPath}\\Files\\Data\\${newUuid}`)
      ).toBe(true);
      await localProvider.deleteDoc(projectPath, newUuid);
      expect(
        await disk.exists(`${projectPath}\\Files\\Data\\${newUuid}`)
      ).toBe(false);
    });

    it('resolves Android SAF external storage .scrivx document URIs to their parent .scriv folder', async () => {
      const safUri =
        'content://com.android.externalstorage.documents/document/primary%3ADocuments%2FMyPhoneNovel.scriv%2FMyPhoneNovel.scrivx';
      expect(normalizePickedAndroidPath(safUri)).toBe(
        '/storage/emulated/0/Documents/MyPhoneNovel.scriv/MyPhoneNovel.scrivx'
      );

      const disk = new InMemoryLocalFsBackend();
      const androidProjectRoot =
        '/storage/emulated/0/Documents/MyPhoneNovel.scriv';
      disk.seedProject(
        androidProjectRoot,
        'MyPhoneNovel.scrivx',
        INITIAL_MOCK_SCRIVX_XML,
        INITIAL_MOCK_RAW_FILES
      );
      disk.setNextPickedDirectory(safUri);

      const localProvider = new LocalFileSystemStorageProvider(disk);
      const picked = await localProvider.pickAndValidateProjectFolder();
      expect(picked).toEqual({
        projectRoot: androidProjectRoot,
        projectName: 'MyPhoneNovel.scriv',
        scrivxFileName: 'MyPhoneNovel.scrivx',
      });
    });

    it('implements listProjects, readScrivx, writeScrivx, readDoc, writeDoc, and deleteDoc on GoogleDriveStorageProvider', async () => {
      const client = new GoogleDriveApiClient({
        getAccessToken: async () => 'demo-token',
        fetchImpl: demoDriveFetch,
      });
      const gdriveProvider = new GoogleDriveStorageProvider(client);

      const projects = await gdriveProvider.listProjects();
      expect(projects.length).toBeGreaterThanOrEqual(2);
      const rootId = projects[0].root;

      const scrivx = await gdriveProvider.readScrivx(rootId);
      expect(scrivx.xmlContent).toContain('<ScrivenerProject');

      const writeRes = await gdriveProvider.writeScrivx(
        rootId,
        scrivx.xmlContent
      );
      expect(writeRes.backupFileName).toMatch(/\.scrivx$/);

      const testUuid = 'E8000000-0000-4000-8000-000000000888';
      await gdriveProvider.writeDoc(rootId, testUuid, {
        contentRtf: '{\\rtf1\\ansi Cloud Provider Test}',
        synopsisTxt: '클라우드 어댑터 시놉시스',
      });

      const doc = await gdriveProvider.readDoc(rootId, testUuid);
      expect(doc.contentRtf).toContain('Cloud Provider Test');
      expect(doc.synopsisTxt).toBe('클라우드 어댑터 시놉시스');

      await gdriveProvider.deleteDoc(rootId, testUuid);
      const afterDelete = await gdriveProvider.readDoc(rootId, testUuid);
      expect(afterDelete.contentRtf).toBe('');
    });
  });

  describe('2. Commercial Built-in Google OAuth 2.0 (PKCE + Custom Deep Link + Silent Refresh)', () => {
    it('completes one-click PKCE login via scrivulysses://oauth/callback deep link and silently refreshes expiring tokens', async () => {
      const builtInConfig = getBuiltInGoogleOAuthConfig();
      expect(builtInConfig.clientId.length).toBeGreaterThan(10);
      expect(builtInConfig.nativeRedirectUri).toBe(
        'scrivulysses://oauth/callback'
      );

      let openedSystemBrowserUrl = '';
      const launched = await useScrivStore
        .getState()
        .startOneClickGoogleLogin({
          isNativeRuntime: true,
          openExternalUrl: async (url) => {
            openedSystemBrowserUrl = url;
          },
        });

      expect(useScrivStore.getState().isOAuthPending).toBe(true);
      const parsedAuthUrl = new URL(openedSystemBrowserUrl);
      expect(parsedAuthUrl.origin + parsedAuthUrl.pathname).toBe(
        'https://accounts.google.com/o/oauth2/v2/auth'
      );
      expect(parsedAuthUrl.searchParams.get('redirect_uri')).toBe(
        'scrivulysses://oauth/callback'
      );
      expect(parsedAuthUrl.searchParams.get('code_challenge_method')).toBe(
        'S256'
      );
      expect(
        parsedAuthUrl.searchParams.get('code_challenge')?.length
      ).toBeGreaterThan(20);

      // Simulate OS returning via custom deep link `scrivulysses://oauth/callback?code=...&state=...`
      let capturedTokenRequestBody = '';
      const mockOAuthFetch = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url === 'https://oauth2.googleapis.com/token') {
            capturedTokenRequestBody = String(init?.body ?? '');
            const params = new URLSearchParams(capturedTokenRequestBody);
            if (params.get('grant_type') === 'refresh_token') {
              return new Response(
                JSON.stringify({
                  access_token: 'ya29.silently-refreshed-token',
                  expires_in: 3600,
                }),
                { status: 200 }
              );
            }
            return new Response(
              JSON.stringify({
                access_token: 'ya29.pkce-initial-access-token',
                refresh_token: '1//pkce-offline-refresh-token',
                expires_in: 3600,
                scope: 'https://www.googleapis.com/auth/drive',
              }),
              { status: 200 }
            );
          }
          if (url.includes('/drive/v3/about')) {
            return new Response(
              JSON.stringify({
                user: { emailAddress: 'author.pkce@scrivapp.io' },
              }),
              { status: 200 }
            );
          }
          return demoDriveFetch(input, init);
        }
      ) as unknown as typeof fetch;

      const callbackDeepLink = `scrivulysses://oauth/callback?code=auth_code_pkce_777&state=${encodeURIComponent(
        launched.state
      )}`;

      const handled = await useScrivStore
        .getState()
        .handleOAuthCallbackUrl(callbackDeepLink, mockOAuthFetch);

      expect(handled).toBe(true);
      expect(capturedTokenRequestBody).toContain('code=auth_code_pkce_777');
      expect(capturedTokenRequestBody).toContain('code_verifier=');
      expect(useScrivStore.getState().isOAuthPending).toBe(false);
      expect(useScrivStore.getState().driveStatus.connected).toBe(true);
      expect(useScrivStore.getState().driveStatus.mode).toBe('oauth');
      expect(useScrivStore.getState().driveStatus.email).toBe(
        'author.pkce@scrivapp.io'
      );

      // Verify Silent Refresh automatically exchanges refresh_token when access_token nears expiry
      const session = loadGoogleAuthSession()!;
      expect(session.refreshToken).toBe('1//pkce-offline-refresh-token');
      saveGoogleAuthSession({
        ...session,
        expiresAt: Date.now() + 10_000, // Expiring in 10s (< 60s threshold)
      });

      const refreshedAccessToken = await ensureValidAccessToken(mockOAuthFetch);
      expect(refreshedAccessToken).toBe('ya29.silently-refreshed-token');
    });

    it('honors runtime-saved OAuth Client ID and Client Secret on pre-built Android APKs when GitHub Secrets were not injected', async () => {
      saveGoogleOAuthCredentials({
        clientId: '9988776655-mobileapk.apps.googleusercontent.com',
        clientSecret: 'GOCSPX-runtime-apk-secret',
      });

      expect(isRealGoogleClientIdConfigured()).toBe(true);
      const cfg = getBuiltInGoogleOAuthConfig();
      expect(cfg.clientId).toBe(
        '9988776655-mobileapk.apps.googleusercontent.com'
      );
      expect(cfg.clientSecret).toBe('GOCSPX-runtime-apk-secret');
    });
  });

  describe('3. Direct Local .scriv Folder Workflow, Real-Time Disk Sync & One-Tap Recent Projects', () => {
    it('opens a local .scriv folder directly, writes .scrivx + RTF + _backup_scrivx in real time, and reopens from recent projects', async () => {
      const disk = new InMemoryLocalFsBackend();
      const androidLocalRoot =
        '/storage/emulated/0/Documents/MoonlightSonata.scriv';
      disk.seedProject(
        androidLocalRoot,
        'MoonlightSonata.scrivx',
        INITIAL_MOCK_SCRIVX_XML,
        INITIAL_MOCK_RAW_FILES
      );
      disk.setNextPickedDirectory(androidLocalRoot);

      const localProvider = new LocalFileSystemStorageProvider(disk);
      setCustomLocalStorageProviderForTesting(localProvider);

      // 1) User clicks [+ 기기에서 .scriv 폴더 열기]
      const opened = await useScrivStore.getState().pickAndOpenLocalFolder();
      expect(opened).toBe(true);
      expect(useScrivStore.getState().storageKind).toBe('local');
      expect(useScrivStore.getState().localProjectRoot).toBe(androidLocalRoot);
      expect(useScrivStore.getState().projectName).toBe(
        'MoonlightSonata.scriv'
      );

      // Recorded in [최근 열어본 로컬 프로젝트]
      const recents = loadRecentLocalProjects();
      expect(recents).toHaveLength(1);
      expect(recents[0].path).toBe(androidLocalRoot);
      expect(recents[0].name).toBe('MoonlightSonata.scriv');

      // 2) Real-time Korean manuscript edit writes directly to Files/Data/[UUID]/content.rtf on disk
      const activeSheetId = useScrivStore.getState().selectedSheetId!;
      const editedText =
        '스마트폰 내부 저장소의 .scriv 폴더에 실시간으로 직접 기록되는 한글 원고입니다.';
      useScrivStore.getState().updateSheetContent(activeSheetId, editedText);
      await useScrivStore.getState().flushLocalDiskWrites();

      const diskRtf = await disk.readTextFile(
        `${androidLocalRoot}/Files/Data/${activeSheetId}/content.rtf`
      );
      expect(decodeRtfToPlainText(diskRtf)).toBe(editedText);

      // 3) Adding a new sheet & deleting from Trash updates .scrivx, creates _backup_scrivx, and deletes UUID dir
      const draftId = useScrivStore.getState().binder[0].uuid;
      const newSheetId = useScrivStore
        .getState()
        .addTextSheet(draftId, '로컬 신작 에필로그')!;
      useScrivStore
        .getState()
        .updateSheetContent(newSheetId, '에필로그 초고 문장');
      await useScrivStore.getState().flushLocalDiskWrites();

      expect(
        await disk.exists(
          `${androidLocalRoot}/Files/Data/${newSheetId}/content.rtf`
        )
      ).toBe(true);
      const backupsAfterAdd = await disk.readDir(
        `${androidLocalRoot}/_backup_scrivx`
      );
      expect(backupsAfterAdd.length).toBeGreaterThanOrEqual(1);

      // Move to Trash (1st delete) -> Empty Trash (permanent delete)
      useScrivStore.getState().deleteBinderItem(newSheetId);
      useScrivStore.getState().emptyTrash();
      await useScrivStore.getState().flushLocalDiskWrites();

      expect(
        await disk.exists(`${androidLocalRoot}/Files/Data/${newSheetId}`)
      ).toBe(false);

      // 4) Switch back to mock cloud project, then reopen local project in one tap via openLocalFolderByPath
      await useScrivStore.getState().resetToMockProject();
      expect(useScrivStore.getState().storageKind).toBe('gdrive');

      await useScrivStore.getState().openLocalFolderByPath(androidLocalRoot);
      expect(useScrivStore.getState().storageKind).toBe('local');
      expect(
        useScrivStore.getState().documents[activeSheetId].content
      ).toBe(editedText);
    });
  });

  describe('4. Two-Card Commercial Launcher UI, Sidebar Storage Icon Badge & Tauri v2 Deep-Link/Dialog Config', () => {
    it('hydrates with zero dummy documents, disconnected Google Drive status, and no demo simulator buttons', async () => {
      await clearAllOfflineCachesFromDb();
      saveGoogleAuthSession({
        mode: 'demo',
        accessToken: 'demo-access-token',
        refreshToken: 'demo-refresh-token',
        expiresAt: Date.now() + 3600_000,
        scope: 'https://www.googleapis.com/auth/drive',
        email: 'writer.ulysses@gmail.com',
      });

      await useScrivStore.getState().hydrateFromStorage();
      const state = useScrivStore.getState();

      expect(state.projectName).toBe(EMPTY_PROJECT_NAME);
      expect(Object.keys(state.documents)).toHaveLength(0);
      expect(state.binder.every((folder) => folder.children.length === 0)).toBe(
        true
      );
      expect(state.selectedSheetId).toBeNull();
      expect(state.driveMapping).toBeNull();
      expect(state.driveStatus.connected).toBe(false);
      expect(state.driveStatus.email).toBeNull();
      expect(state.isProjectExplorerOpen).toBe(true);
    });

    it('renders the two intuitive launcher cards ([Google Drive 연결하기] & [기기 내부의 .scriv 폴더 열기]), removes manual Client ID inputs, and switches sidebar icon badges', async () => {
      const disk = new InMemoryLocalFsBackend();
      const localPath = 'D:/Writing/MyLocalBook.scriv';
      disk.seedProject(
        localPath,
        'MyLocalBook.scrivx',
        INITIAL_MOCK_SCRIVX_XML,
        INITIAL_MOCK_RAW_FILES
      );
      setCustomLocalStorageProviderForTesting(
        new LocalFileSystemStorageProvider(disk)
      );

      useScrivStore.getState().setProjectExplorerOpen(true);
      useScrivStore.getState().setSettingsOpen(true);

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);

      await act(async () => {
        root.render(
          <div>
            <LibraryPane />
            <DriveProjectExplorerModal />
            <SettingsModal />
          </div>
        );
      });

      // Verify two large cards in Launcher Modal
      const gdriveCard = container.querySelector(
        '[data-testid="launcher-card-gdrive"]'
      );
      const localCard = container.querySelector(
        '[data-testid="launcher-card-local"]'
      );
      expect(gdriveCard).not.toBeNull();
      expect(localCard).not.toBeNull();
      expect(gdriveCard?.textContent).toContain('Google Drive 연결하기');
      expect(gdriveCard?.textContent).toContain('Google 계정으로 계속하기');
      expect(localCard?.textContent).toContain('기기 내부의 .scriv 폴더 열기');
      expect(localCard?.textContent).toContain('+ 기기에서 .scriv 폴더 열기');

      // Ensure developer-only manual Client ID / manual token / demo simulator buttons are removed
      expect(container.textContent).not.toContain('Google OAuth Client ID 설정');
      expect(container.textContent).not.toContain(
        'apps.googleusercontent.com'
      );
      expect(container.textContent).not.toContain(
        '오프라인 데모 클라우드로 둘러보기'
      );
      expect(container.textContent).not.toContain(
        '기본 더미 Scrivener 프로젝트로 초기화'
      );

      // Verify LibraryPane badge starts as `gdrive` and switches to `local` when local folder opens
      const badgeBefore = container.querySelector(
        '[data-testid="storage-mode-badge"]'
      );
      expect(badgeBefore?.getAttribute('data-storage-kind')).toBe('gdrive');

      await act(async () => {
        await useScrivStore.getState().openLocalFolderByPath(localPath);
      });

      const badgeAfter = container.querySelector(
        '[data-testid="storage-mode-badge"]'
      );
      expect(badgeAfter?.getAttribute('data-storage-kind')).toBe('local');
      expect(badgeAfter?.textContent).toContain('내 기기 로컬 모드');
      expect(container.textContent).toContain('최근 열어본 로컬 프로젝트');

      await act(async () => {
        root.unmount();
      });
      container.remove();
    });

    it('registers Tauri v2 dialog, opener (Android/Windows external browser), shell, deep-link (desktop + mobile scrivulysses://), and full fs permissions in tauri.conf.json & capabilities/default.json', () => {
      const rootDir = path.resolve(__dirname, '../../../../');
      const tauriConf = JSON.parse(
        fs.readFileSync(path.join(rootDir, 'src-tauri/tauri.conf.json'), 'utf-8')
      ) as {
        plugins?: {
          'deep-link'?: {
            desktop?: { schemes?: string[] };
            mobile?: Array<{
              scheme?: string[];
              host?: string;
              pathPrefix?: string[];
              appLink?: boolean;
            }>;
          };
        };
      };
      expect(tauriConf.plugins?.['deep-link']?.desktop?.schemes).toContain(
        'scrivulysses'
      );
      expect(tauriConf.plugins?.['deep-link']?.mobile?.[0]?.scheme).toContain(
        'scrivulysses'
      );
      expect(tauriConf.plugins?.['deep-link']?.mobile?.[0]?.host).toBe('oauth');

      const cap = JSON.parse(
        fs.readFileSync(
          path.join(rootDir, 'src-tauri/capabilities/default.json'),
          'utf-8'
        )
      ) as {
        permissions: Array<string | { identifier: string }>;
      };

      const requiredPerms = [
        'dialog:allow-open',
        'opener:default',
        'shell:allow-open',
        'deep-link:default',
        'fs:allow-read',
        'fs:allow-write',
        'fs:allow-mkdir',
        'fs:allow-remove',
        'fs:allow-exists',
        'fs:allow-stat',
      ];
      for (const perm of requiredPerms) {
        expect(cap.permissions).toContain(perm);
      }

      expect(
        cap.permissions.some(
          (p) => typeof p === 'object' && p.identifier === 'opener:allow-open-url'
        )
      ).toBe(true);

      expect(fs.existsSync(path.join(rootDir, '.env'))).toBe(true);
    });

    it('patches generated AndroidManifest.xml idempotently (including Android 11+ browser <queries>) and configures GitHub Actions Android APK workflow without deprecated setup-android tools package', async () => {
      const rootDir = path.resolve(__dirname, '../../../../');
      const workflowPath = path.join(
        rootDir,
        '.github/workflows/build-android-apk.yml'
      );
      expect(fs.existsSync(workflowPath)).toBe(true);
      const workflowYaml = fs.readFileSync(workflowPath, 'utf-8');
      expect(workflowYaml).not.toContain('android-actions/setup-android');
      expect(workflowYaml).toContain('npx tauri android init --ci');
      expect(workflowYaml).toContain(
        'npx tauri android build --apk --target aarch64 --ci'
      );
      expect(workflowYaml).toContain('apksigner');
      expect(workflowYaml).toContain('actions/upload-artifact@v4');

      // Dynamically import scripts/patch-android-manifest.mjs and test idempotency
      const patcherModulePath =
        '../../../../scripts/patch-android-manifest.mjs';
      const { patchAndroidManifestContent } = (await import(
        patcherModulePath
      )) as {
        patchAndroidManifestContent: (xml: string) => string;
      };

      const sampleTauriManifest = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name">
        <activity
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize"
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>`;

      const patchedOnce = patchAndroidManifestContent(sampleTauriManifest);
      expect(patchedOnce).toContain('READ_EXTERNAL_STORAGE');
      expect(patchedOnce).toContain('WRITE_EXTERNAL_STORAGE');
      expect(patchedOnce).toContain('MANAGE_EXTERNAL_STORAGE');
      expect(patchedOnce).toContain('<queries>');
      expect(patchedOnce).toContain('android:scheme="https"');
      expect(patchedOnce).toContain('android:requestLegacyExternalStorage="true"');
      expect(patchedOnce).toContain('android:launchMode="singleTask"');
      expect(patchedOnce).toContain('android:scheme="scrivulysses"');
      expect(patchedOnce).toContain('android:pathPrefix="/callback"');

      // Running a second time must be 100% idempotent
      const patchedTwice = patchAndroidManifestContent(patchedOnce);
      expect(patchedTwice).toBe(patchedOnce);
    });
  });
});
