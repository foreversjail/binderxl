import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildGoogleOAuthAuthorizeUrl,
  clearGoogleAuthSession,
  demoDriveFetch,
  ensureValidAccessToken,
  exchangeAuthorizationCodeForTokens,
  GOOGLE_DRIVE_SCOPE,
  GoogleDriveApiClient,
  listDemoFolderFiles,
  saveGoogleAuthSession,
  simulateRemotePcEditOnDemoDrive,
} from '../../drive';
import { loadCachedProject, loadDirtySyncQueueFromDb } from '../../db';
import { encodePlainTextToRtf, decodeRtfToPlainText } from '../rtfCodec';
import { useScrivStore } from '../../../store/useScrivStore';
import { findParentOfItem } from '../../../utils/treeUtils';

describe('Step 5: Google Drive API v3, Offline-First Caching, Sync Guard & Rolling Backups', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    clearGoogleAuthSession();
    await useScrivStore.getState().resetToMockProject();
  });

  describe('1. OAuth 2.0 Authentication & Refresh Token Session Management', () => {
    it('builds PKCE authorization URL with https://www.googleapis.com/auth/drive scope and offline access', async () => {
      const { url, codeVerifier } = await buildGoogleOAuthAuthorizeUrl({
        clientId: 'test-client-id.apps.googleusercontent.com',
        redirectUri: 'http://localhost:5173/oauth/callback',
      });

      expect(codeVerifier.length).toBeGreaterThan(20);
      expect(url).toContain('accounts.google.com/o/oauth2/v2/auth');
      expect(url).toContain(encodeURIComponent(GOOGLE_DRIVE_SCOPE));
      expect(url).toContain('access_type=offline');
    });

    it('exchanges auth code and automatically refreshes expired access_token using refresh_token', async () => {
      const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input);
        if (url.includes('oauth2.googleapis.com/token')) {
          const body = String(init?.body ?? '');
          if (body.includes('grant_type=authorization_code')) {
            return new Response(
              JSON.stringify({
                access_token: 'initial-access-token',
                refresh_token: 'stored-refresh-token',
                expires_in: 10, // expires within <60s threshold so next call refreshes
                scope: GOOGLE_DRIVE_SCOPE,
              }),
              { status: 200 }
            );
          }
          if (body.includes('grant_type=refresh_token')) {
            return new Response(
              JSON.stringify({
                access_token: 'refreshed-access-token-v2',
                expires_in: 3600,
                scope: GOOGLE_DRIVE_SCOPE,
              }),
              { status: 200 }
            );
          }
        }
        return new Response(
          JSON.stringify({ user: { emailAddress: 'author@example.com' } }),
          { status: 200 }
        );
      });

      const session = await exchangeAuthorizationCodeForTokens(
        {
          code: 'auth-code-123',
          clientId: 'my-client-id',
          redirectUri: 'http://localhost:5173',
          codeVerifier: 'pkce-verifier-xyz',
        },
        mockFetch
      );

      expect(session.accessToken).toBe('initial-access-token');
      expect(session.refreshToken).toBe('stored-refresh-token');
      expect(session.email).toBe('author@example.com');

      // Force expiration & verify ensureValidAccessToken refreshes automatically
      saveGoogleAuthSession({
        ...session,
        expiresAt: Date.now() - 5_000,
      });

      const validToken = await ensureValidAccessToken(mockFetch);
      expect(validToken).toBe('refreshed-access-token-v2');
    });
  });

  describe('2. .scriv Project Explorer & Drive ID Mapping Table', () => {
    it('discovers .scriv folders in Google Drive and builds .scrivx + Files/Data/[UUID] ID mappings', async () => {
      const projects = await useScrivStore.getState().refreshDriveProjectList();
      expect(projects.length).toBeGreaterThanOrEqual(2);
      expect(projects.every((p) => p.name.endsWith('.scriv'))).toBe(true);

      const starlight = projects.find((p) => p.name === '별빛 연대기.scriv')!;
      expect(starlight).toBeDefined();

      await useScrivStore.getState().openDriveProject(starlight);

      const state = useScrivStore.getState();
      expect(state.projectName).toBe('별빛 연대기.scriv');
      expect(state.driveMapping?.scrivxFileId).toBe(
        'demo-proj-starlight-scrivx'
      );
      expect(
        state.driveMapping?.dataFoldersByUuid[
          'D1000000-0000-4000-8000-000000000101'
        ]?.contentFileId
      ).toBeTruthy();
      expect(
        state.documents['D1000000-0000-4000-8000-000000000101'].content
      ).toContain('해발 삼천 미터의 능선 위에서');
      expect(state.syncItems.__scrivx__.serverModifiedTime).toBeTruthy();
    });
  });

  describe('3. Offline-First Caching, Dirty Sync Queue & Background Upload', () => {
    it('queues dirty changes in IndexedDB while offline and automatically uploads via PATCH/POST when back online', async () => {
      const store = useScrivStore.getState();
      const sheetId = store.selectedSheetId!;
      const draftFolderId = store.binder[0].uuid;

      // Switch to Offline mode (e.g. subway environment)
      store.setNetworkOnline(false);
      expect(useScrivStore.getState().driveStatus.syncState).toBe('offline');

      // Edit existing sheet + create a new sheet while offline
      useScrivStore
        .getState()
        .updateSheetContent(sheetId, '지하철 오프라인 상태에서 집필한 문장입니다.');
      const offlineNewUuid = useScrivStore
        .getState()
        .addTextSheet(draftFolderId, '오프라인 신설 챕터')!;
      useScrivStore
        .getState()
        .updateSheetContent(offlineNewUuid, '새 UUID 폴더와 RTF가 온라인 복귀 시 생성됩니다.');

      const offlineState = useScrivStore.getState();
      expect(offlineState.driveStatus.syncState).toBe('offline');
      expect(offlineState.driveStatus.dirtyCount).toBeGreaterThanOrEqual(3);
      expect(offlineState.syncItems[`${sheetId}:content`].dirty).toBe(true);
      expect(offlineState.syncItems[`${sheetId}:content`].localModifiedTime).toBeTruthy();

      // Verify IndexedDB Sync Queue & CachedProjectSnapshot recorded the dirty items
      const queuedInDb = await loadDirtySyncQueueFromDb('project:demo-proj-voyage');
      expect(queuedInDb.some((q) => q.key === `${sheetId}:content`)).toBe(true);
      const cachedSnap = await loadCachedProject('project:demo-proj-voyage');
      expect(cachedSnap?.documents[sheetId].content).toBe(
        '지하철 오프라인 상태에서 집필한 문장입니다.'
      );

      // Reconnect network -> automatic background sync flushes dirty queue
      useScrivStore.getState().setNetworkOnline(true);
      // Wait for async flushSyncQueue to complete
      await vi.waitFor(() => {
        expect(useScrivStore.getState().driveStatus.syncState).toBe('synced');
      });

      const syncedState = useScrivStore.getState();
      expect(syncedState.driveStatus.dirtyCount).toBe(0);
      expect(syncedState.syncItems[`${sheetId}:content`].dirty).toBe(false);

      // Verify newly created offline UUID folder and content.rtf were uploaded via POST to Google Drive
      const newCloudEntry =
        syncedState.driveMapping?.dataFoldersByUuid[offlineNewUuid];
      expect(newCloudEntry?.contentFileId).toBeTruthy();

      const client = new GoogleDriveApiClient({
        getAccessToken: async () => 'demo-token',
        fetchImpl: demoDriveFetch,
      });
      const downloadedRtf = await client.downloadFileText(
        newCloudEntry!.contentFileId!
      );
      expect(decodeRtfToPlainText(downloadedRtf)).toBe(
        '새 UUID 폴더와 RTF가 온라인 복귀 시 생성됩니다.'
      );
    });
  });

  describe('4. Smart Conflict Guard (Sync Guard) & 3 Resolution Choices', () => {
    it('pauses upload when cloud modifiedTime is newer, and preserves 100% of BOTH manuscripts on [안전하게 새 파일로 분리 저장 (권장)]', async () => {
      const initialState = useScrivStore.getState();
      const sheetId = initialState.selectedSheetId!;
      const origTitle = '프롤로그: 마지막 종이책의 냄새';
      const origParent = findParentOfItem(initialState.binder, sheetId)!;
      const contentFileId =
        initialState.driveMapping!.dataFoldersByUuid[sheetId].contentFileId!;

      // 1) Simulate Windows PC Scrivener editing the same sheet on Google Drive
      const pcText = '윈도우 PC Scrivener에서 수정하여 업로드된 최신 원고입니다.';
      simulateRemotePcEditOnDemoDrive({
        fileId: contentFileId,
        newRawContent: encodePlainTextToRtf(pcText),
        modifiedTime: '2026-11-01T12:00:00.000Z',
      });

      // 2) User edits the same sheet on Mobile before pulling
      const mobileText = '모바일에서 비행기 모드 중 열정적으로 작성한 원고입니다.';
      useScrivStore.getState().updateSheetContent(sheetId, mobileText);

      // 3) Attempt background sync -> Sync Guard MUST detect newer modifiedTime & pause!
      await useScrivStore.getState().flushSyncQueue();

      const pausedState = useScrivStore.getState();
      expect(pausedState.driveStatus.syncState).toBe('conflict');
      expect(pausedState.activeConflict).not.toBeNull();
      expect(pausedState.activeConflict?.uuid).toBe(sheetId);
      expect(pausedState.activeConflict?.remoteServerModifiedTime).toBe(
        '2026-11-01T12:00:00.000Z'
      );

      // Verify cloud file was NOT overwritten while paused!
      const client = new GoogleDriveApiClient({
        getAccessToken: async () => 'demo-token',
        fetchImpl: demoDriveFetch,
      });
      expect(
        decodeRtfToPlainText(await client.downloadFileText(contentFileId))
      ).toBe(pcText);

      // 4) Choose Option 1: [안전하게 새 파일로 분리 저장 (권장)] ('split-save')
      await useScrivStore.getState().resolveSyncConflict('split-save');

      const resolvedState = useScrivStore.getState();
      expect(resolvedState.activeConflict).toBeNull();
      expect(resolvedState.driveStatus.syncState).toBe('synced');

      // Original UUID now holds the PC version (100% preserved)
      expect(resolvedState.documents[sheetId].content).toBe(pcText);

      // New forked UUID exists in the exact same parent folder right after original item!
      const updatedParent = findParentOfItem(resolvedState.binder, sheetId)!;
      expect(updatedParent.uuid).toBe(origParent.uuid);
      const origIndex = updatedParent.children.findIndex(
        (c) => c.uuid === sheetId
      );
      const forkedItem = updatedParent.children[origIndex + 1];
      expect(forkedItem).toBeDefined();
      expect(forkedItem.title).toContain(`${origTitle} (모바일 사본_`);

      // Mobile manuscript is 100% preserved in the forked UUID both locally and on Google Drive!
      expect(resolvedState.documents[forkedItem.uuid].content).toBe(mobileText);
      const forkedDriveFileId =
        resolvedState.driveMapping!.dataFoldersByUuid[forkedItem.uuid]
          ?.contentFileId;
      expect(forkedDriveFileId).toBeTruthy();
      expect(
        decodeRtfToPlainText(await client.downloadFileText(forkedDriveFileId!))
      ).toBe(mobileText);
    });

    it('supports Option 2 [내 모바일 버전으로 덮어쓰기] and Option 3 [클라우드 버전 불러오기]', async () => {
      const sheetId = useScrivStore.getState().selectedSheetId!;
      const contentFileId =
        useScrivStore.getState().driveMapping!.dataFoldersByUuid[sheetId]
          .contentFileId!;

      // Test Option 3: [클라우드 버전 불러오기] ('load-cloud')
      simulateRemotePcEditOnDemoDrive({
        fileId: contentFileId,
        newRawContent: encodePlainTextToRtf('클라우드 최신 본문 A'),
        modifiedTime: '2026-11-01T13:00:00.000Z',
      });
      useScrivStore.getState().updateSheetContent(sheetId, '취소할 모바일 초안');
      await useScrivStore.getState().flushSyncQueue();
      expect(useScrivStore.getState().activeConflict).not.toBeNull();

      await useScrivStore.getState().resolveSyncConflict('load-cloud');
      expect(useScrivStore.getState().activeConflict).toBeNull();
      expect(useScrivStore.getState().documents[sheetId].content).toBe(
        '클라우드 최신 본문 A'
      );

      // Test Option 2: [내 모바일 버전으로 덮어쓰기] ('overwrite-mobile')
      simulateRemotePcEditOnDemoDrive({
        fileId: contentFileId,
        newRawContent: encodePlainTextToRtf('클라우드 본문 B'),
        modifiedTime: '2026-11-01T14:00:00.000Z',
      });
      useScrivStore
        .getState()
        .updateSheetContent(sheetId, '강제 업로드할 내 모바일 본문');
      await useScrivStore.getState().flushSyncQueue();
      expect(useScrivStore.getState().activeConflict).not.toBeNull();

      await useScrivStore.getState().resolveSyncConflict('overwrite-mobile');
      expect(useScrivStore.getState().activeConflict).toBeNull();
      expect(useScrivStore.getState().driveStatus.syncState).toBe('synced');

      const client = new GoogleDriveApiClient({
        getAccessToken: async () => 'demo-token',
        fetchImpl: demoDriveFetch,
      });
      expect(
        decodeRtfToPlainText(await client.downloadFileText(contentFileId))
      ).toBe('강제 업로드할 내 모바일 본문');
    });
  });

  describe('5. .scrivx Automatic Rolling Backup (Max 5 Backups Retained)', () => {
    it('creates 프로젝트명_backup_YYYYMMDD_HHMMSS.scrivx in _backup_scrivx before structural updates and prunes to latest 5', async () => {
      const sheetId = useScrivStore.getState().selectedSheetId!;

      // Perform 7 structural binder renames + syncs
      for (let i = 1; i <= 7; i += 1) {
        useScrivStore
          .getState()
          .renameBinderItem(sheetId, `챕터 제목 변경 ${i}회차`);
        await useScrivStore.getState().flushSyncQueue();
      }

      const state = useScrivStore.getState();
      const backupFolderId = state.driveMapping?.backupFolderId;
      expect(backupFolderId).toBeTruthy();

      const backups = listDemoFolderFiles(backupFolderId!);
      expect(backups).toHaveLength(5);
      for (const b of backups) {
        expect(b.name).toMatch(/^우주 끝의 서점_backup_\d{8}_\d{6}\.scrivx$/);
      }
    });
  });
});
