import { act } from 'react';
import { createRoot } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ConflictResolutionModal } from '../../../components/ConflictResolutionModal';
import { DriveProjectExplorerModal } from '../../../components/DriveProjectExplorerModal';
import { LibraryPane } from '../../../components/LibraryPane';
import { SettingsModal } from '../../../components/SettingsModal';
import {
  INITIAL_MOCK_RAW_FILES,
  INITIAL_MOCK_SCRIVX_XML,
} from '../../../data/mockScrivenerProject';
import {
  clearAllOfflineCachesFromDb,
  loadCachedProject,
} from '../../db';
import {
  clearGoogleAuthSession,
  stopSilentTokenRefresh,
} from '../../drive';
import {
  clearDropboxAuthSession,
  DROPBOX_AUTH_ENDPOINT,
  DROPBOX_SCOPES,
  DROPBOX_TOKEN_ENDPOINT,
  DropboxApiClient,
  encodeDropboxApiArgHeader,
  ensureValidDropboxAccessToken,
  loadDropboxAuthSession,
  saveDropboxAppKey,
  saveDropboxAuthSession,
  stopDropboxSilentTokenRefresh,
} from '../../dropbox';
import {
  clearRecentLocalProjects,
  DropboxConflictError,
  DropboxStorageProvider,
  InMemoryLocalFsBackend,
  LocalFileSystemStorageProvider,
} from '../../storage';
import { decodeRtfToPlainText, encodePlainTextToRtf } from '../rtfCodec';
import {
  setCustomDriveClientForTesting,
  setCustomDropboxClientForTesting,
  setCustomLocalStorageProviderForTesting,
  useScrivStore,
} from '../../../store/useScrivStore';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface MockDropboxNode {
  tag: 'file' | 'folder';
  id: string;
  name: string;
  pathDisplay: string;
  pathLower: string;
  content: string;
  serverModified: string;
}

/**
 * Realistic in-memory Dropbox HTTP API v2 mock server that enforces:
 * - Pure 7-bit ASCII `Dropbox-API-Arg` headers (throws if non-ASCII > 0x7f is sent)
 * - Exact endpoints: `files/list_folder`, `files/download` (with `dropbox-api-result` header),
 *   `files/get_metadata`, `files/upload` (`mode: 'overwrite'`), `files/copy_v2`, `files/delete_v2`
 */
function createMockDropboxCloud() {
  const nodes = new Map<string, MockDropboxNode>();
  const apiLog: Array<{ url: string; arg?: unknown; body?: unknown }> = [];
  let idCounter = 1;
  let timestampStep = 0;

  const nextServerModified = () => {
    timestampStep += 1;
    return new Date(
      Date.parse('2026-11-01T10:00:00.000Z') + timestampStep * 1000
    ).toISOString();
  };

  const ensureParentFolders = (fullPathDisplay: string) => {
    const clean = fullPathDisplay.replace(/\/+$/, '');
    const parts = clean.split('/').filter(Boolean);
    let curDisplay = '';
    for (let i = 0; i < parts.length - 1; i += 1) {
      curDisplay += `/${parts[i]}`;
      const lower = curDisplay.toLowerCase();
      if (!nodes.has(lower)) {
        nodes.set(lower, {
          tag: 'folder',
          id: `id:dbx-folder-${idCounter++}`,
          name: parts[i],
          pathDisplay: curDisplay,
          pathLower: lower,
          content: '',
          serverModified: nextServerModified(),
        });
      }
    }
  };

  const putFolder = (pathDisplay: string) => {
    const clean = pathDisplay.replace(/\/+$/, '');
    ensureParentFolders(clean);
    const parts = clean.split('/').filter(Boolean);
    const name = parts[parts.length - 1];
    const lower = clean.toLowerCase();
    const existing = nodes.get(lower);
    const folderNode: MockDropboxNode = {
      tag: 'folder',
      id: existing?.id ?? `id:dbx-folder-${idCounter++}`,
      name,
      pathDisplay: clean,
      pathLower: lower,
      content: '',
      serverModified: nextServerModified(),
    };
    nodes.set(lower, folderNode);
    return folderNode;
  };

  const putFile = (
    pathDisplay: string,
    content: string,
    explicitServerModified?: string
  ) => {
    const clean = pathDisplay.replace(/\/+$/, '');
    ensureParentFolders(clean);
    const parts = clean.split('/').filter(Boolean);
    const name = parts[parts.length - 1];
    const lower = clean.toLowerCase();
    const existing = nodes.get(lower);
    const fileNode: MockDropboxNode = {
      tag: 'file',
      id: existing?.id ?? `id:dbx-file-${idCounter++}`,
      name,
      pathDisplay: clean,
      pathLower: lower,
      content,
      serverModified: explicitServerModified ?? nextServerModified(),
    };
    nodes.set(lower, fileNode);
    return fileNode;
  };

  const parseAsciiDropboxArgHeader = (init?: RequestInit): Record<string, unknown> => {
    const rawHeaders = init?.headers as Record<string, string> | undefined;
    const rawArg =
      rawHeaders?.['Dropbox-API-Arg'] ?? rawHeaders?.['dropbox-api-arg'] ?? '';
    for (let i = 0; i < rawArg.length; i += 1) {
      if (rawArg.charCodeAt(i) > 0x7f) {
        throw new Error(
          `Non-ASCII character leaked into Dropbox-API-Arg header: ${rawArg}`
        );
      }
    }
    return JSON.parse(rawArg) as Record<string, unknown>;
  };

  const toMetadataJson = (node: MockDropboxNode) => ({
    '.tag': node.tag,
    id: node.id,
    name: node.name,
    path_display: node.pathDisplay,
    path_lower: node.pathLower,
    ...(node.tag === 'file' ? { server_modified: node.serverModified } : {}),
  });

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();

    if (url === 'https://api.dropboxapi.com/2/files/list_folder') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        path: string;
        recursive?: boolean;
      };
      apiLog.push({ url, body });
      const baseLower = body.path ? body.path.toLowerCase().replace(/\/+$/, '') : '';

      if (baseLower && !nodes.has(baseLower)) {
        return new Response(
          JSON.stringify({
            error_summary: 'path/not_found/...',
            error: { '.tag': 'path', path: { '.tag': 'not_found' } },
          }),
          { status: 409 }
        );
      }

      const entries: Array<Record<string, unknown>> = [];
      for (const node of nodes.values()) {
        if (!baseLower) {
          const depth = node.pathLower.split('/').filter(Boolean).length;
          if (body.recursive ? depth >= 1 : depth === 1) {
            entries.push(toMetadataJson(node));
          }
        } else if (node.pathLower.startsWith(`${baseLower}/`)) {
          const rel = node.pathLower.slice(baseLower.length + 1);
          if (body.recursive || !rel.includes('/')) {
            entries.push(toMetadataJson(node));
          }
        }
      }

      return new Response(
        JSON.stringify({
          entries,
          cursor: 'mock-cursor',
          has_more: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://api.dropboxapi.com/2/files/get_metadata') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { path: string };
      apiLog.push({ url, body });
      const node = nodes.get(body.path.toLowerCase().replace(/\/+$/, ''));
      if (!node) {
        return new Response(
          JSON.stringify({
            error_summary: 'path/not_found/.',
            error: { '.tag': 'path', path: { '.tag': 'not_found' } },
          }),
          { status: 409 }
        );
      }
      return new Response(JSON.stringify(toMetadataJson(node)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url === 'https://content.dropboxapi.com/2/files/download') {
      const arg = parseAsciiDropboxArgHeader(init) as { path: string };
      apiLog.push({ url, arg });
      const node = nodes.get(arg.path.toLowerCase().replace(/\/+$/, ''));
      if (!node || node.tag !== 'file') {
        return new Response(
          JSON.stringify({
            error_summary: 'path/not_found/..',
            error: { '.tag': 'path', path: { '.tag': 'not_found' } },
          }),
          { status: 409 }
        );
      }
      return new Response(node.content, {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'dropbox-api-result': encodeDropboxApiArgHeader(toMetadataJson(node)),
        },
      });
    }

    if (url === 'https://content.dropboxapi.com/2/files/upload') {
      const arg = parseAsciiDropboxArgHeader(init) as {
        path: string;
        mode: string;
      };
      const rawBody = init?.body;
      const content =
        rawBody instanceof Uint8Array || ArrayBuffer.isView(rawBody)
          ? new TextDecoder('utf-8').decode(rawBody as ArrayBufferView)
          : rawBody instanceof ArrayBuffer
            ? new TextDecoder('utf-8').decode(rawBody)
            : String(rawBody ?? '');
      apiLog.push({ url, arg, body: content });
      expect(arg.mode).toBe('overwrite');
      const saved = putFile(arg.path, content);
      return new Response(JSON.stringify(toMetadataJson(saved)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url === 'https://api.dropboxapi.com/2/files/copy_v2') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        from_path: string;
        to_path: string;
        autorename?: boolean;
      };
      apiLog.push({ url, body });
      const src = nodes.get(body.from_path.toLowerCase().replace(/\/+$/, ''));
      if (!src) {
        return new Response(
          JSON.stringify({ error_summary: 'from_lookup/not_found/.' }),
          { status: 409 }
        );
      }
      let targetPath = body.to_path.replace(/\/+$/, '');
      if (body.autorename && nodes.has(targetPath.toLowerCase())) {
        const dotIdx = targetPath.lastIndexOf('.');
        const stem = dotIdx > 0 ? targetPath.slice(0, dotIdx) : targetPath;
        const ext = dotIdx > 0 ? targetPath.slice(dotIdx) : '';
        let seq = 1;
        while (nodes.has(`${stem} (${seq})${ext}`.toLowerCase())) {
          seq += 1;
        }
        targetPath = `${stem} (${seq})${ext}`;
      }
      const copied = putFile(targetPath, src.content);
      return new Response(
        JSON.stringify({ metadata: toMetadataJson(copied) }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://api.dropboxapi.com/2/files/delete_v2') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { path: string };
      apiLog.push({ url, body });
      const targetLower = body.path.toLowerCase().replace(/\/+$/, '');
      const existing = nodes.get(targetLower);
      if (!existing) {
        return new Response(
          JSON.stringify({ error_summary: 'path_lookup/not_found/.' }),
          { status: 409 }
        );
      }
      for (const key of Array.from(nodes.keys())) {
        if (key === targetLower || key.startsWith(`${targetLower}/`)) {
          nodes.delete(key);
        }
      }
      return new Response(
        JSON.stringify({ metadata: toMetadataJson(existing) }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://api.dropboxapi.com/2/files/create_folder_v2') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { path: string };
      apiLog.push({ url, body });
      const created = putFolder(body.path);
      return new Response(
        JSON.stringify({ metadata: toMetadataJson(created) }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    throw new Error(`Unhandled mock Dropbox URL: ${url}`);
  };

  return {
    nodes,
    apiLog,
    putFolder,
    putFile,
    fetchImpl,
  };
}

function seedKoreanScrivProjectInDropbox(
  cloud: ReturnType<typeof createMockDropboxCloud>,
  projectRoot = '/소설작업/별빛연대기.scriv'
) {
  cloud.putFolder(projectRoot);
  cloud.putFile(
    `${projectRoot}/별빛연대기.scrivx`,
    INITIAL_MOCK_SCRIVX_XML,
    '2026-11-01T09:00:00Z'
  );
  for (const [uuid, files] of Object.entries(INITIAL_MOCK_RAW_FILES)) {
    const base = `${projectRoot}/Files/Data/${uuid}`;
    cloud.putFolder(base);
    if (files.contentRtf) {
      cloud.putFile(
        `${base}/content.rtf`,
        files.contentRtf,
        '2026-11-01T09:00:00Z'
      );
    }
    if (files.synopsisTxt) {
      cloud.putFile(
        `${base}/synopsis.txt`,
        files.synopsisTxt,
        '2026-11-01T09:00:00Z'
      );
    }
    if (files.notesRtf) {
      cloud.putFile(
        `${base}/notes.rtf`,
        files.notesRtf,
        '2026-11-01T09:00:00Z'
      );
    }
  }
}

describe('Step 8: Dropbox API v2 Integration & Multi-Cloud Storage Expansion', () => {
  beforeEach(async () => {
    stopSilentTokenRefresh();
    stopDropboxSilentTokenRefresh();
    setCustomDriveClientForTesting(null);
    setCustomDropboxClientForTesting(null);
    setCustomLocalStorageProviderForTesting(null);
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearGoogleAuthSession();
    clearDropboxAuthSession();
    clearRecentLocalProjects();
    await clearAllOfflineCachesFromDb();
    await useScrivStore.getState().hydrateFromStorage();
  });

  it('configures VITE_DROPBOX_APP_KEY in .env/.env.example and allows Dropbox API domains in Tauri CSP & capabilities', () => {
    const rootDir = path.resolve(__dirname, '../../../../');
    const envExample = fs.readFileSync(
      path.join(rootDir, '.env.example'),
      'utf-8'
    );
    expect(envExample).toContain('VITE_DROPBOX_APP_KEY=');

    const tauriConf = JSON.parse(
      fs.readFileSync(path.join(rootDir, 'src-tauri/tauri.conf.json'), 'utf-8')
    ) as { app?: { security?: { csp?: string } } };
    const csp = tauriConf.app?.security?.csp ?? '';
    expect(csp).toContain('https://api.dropboxapi.com');
    expect(csp).toContain('https://content.dropboxapi.com');
    expect(csp).toContain('https://www.dropbox.com');

    const capabilities = fs.readFileSync(
      path.join(rootDir, 'src-tauri/capabilities/default.json'),
      'utf-8'
    );
    expect(capabilities).toContain('https://api.dropboxapi.com/**');
    expect(capabilities).toContain('https://content.dropboxapi.com/**');
    expect(capabilities).toContain('https://www.dropbox.com/**');
  });

  it('implements Dropbox OAuth 2.0 PKCE (token_access_type=offline, exact scopes), token persistence, and automatic refresh_token renewal', async () => {
    saveDropboxAppKey('dbx-test-app-key-123');
    let openedAuthUrl = '';

    const launched = await useScrivStore.getState().startOneClickDropboxLogin({
      openExternalUrl: async (url) => {
        openedAuthUrl = url;
      },
      isNativeRuntime: true,
    });

    expect(openedAuthUrl.startsWith(`${DROPBOX_AUTH_ENDPOINT}?`)).toBe(true);
    const parsedAuth = new URL(openedAuthUrl);
    expect(parsedAuth.searchParams.get('client_id')).toBe(
      'dbx-test-app-key-123'
    );
    expect(parsedAuth.searchParams.get('response_type')).toBe('code');
    expect(parsedAuth.searchParams.get('token_access_type')).toBe('offline');
    expect(parsedAuth.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsedAuth.searchParams.get('code_challenge')).toBeTruthy();
    expect(parsedAuth.searchParams.get('scope')).toBe(
      'files.metadata.read files.content.read files.content.write'
    );
    expect(DROPBOX_SCOPES).toBe(
      'files.metadata.read files.content.read files.content.write'
    );

    const cloud = createMockDropboxCloud();
    seedKoreanScrivProjectInDropbox(cloud);
    setCustomDropboxClientForTesting(
      new DropboxApiClient({
        getAccessToken: async () => 'dbx-initial-access-token',
        fetchImpl: cloud.fetchImpl,
      })
    );

    const oauthFetchMock: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === DROPBOX_TOKEN_ENDPOINT) {
        const params = new URLSearchParams(String(init?.body ?? ''));
        if (params.get('grant_type') === 'authorization_code') {
          expect(params.get('code')).toBe('dbx-auth-code-xyz');
          expect(params.get('client_id')).toBe('dbx-test-app-key-123');
          expect(params.get('code_verifier')).toBeTruthy();
          return new Response(
            JSON.stringify({
              access_token: 'dbx-initial-access-token',
              refresh_token: 'dbx-offline-refresh-token',
              expires_in: 14400,
              account_id: 'dbid:AAA12345',
            }),
            { status: 200 }
          );
        }
        if (params.get('grant_type') === 'refresh_token') {
          expect(params.get('refresh_token')).toBe('dbx-offline-refresh-token');
          expect(params.get('client_id')).toBe('dbx-test-app-key-123');
          return new Response(
            JSON.stringify({
              access_token: 'dbx-refreshed-access-token',
              expires_in: 14400,
            }),
            { status: 200 }
          );
        }
      }
      if (url === 'https://api.dropboxapi.com/2/users/get_current_account') {
        return new Response(
          JSON.stringify({ email: 'scrivener.author@dropbox.test' }),
          { status: 200 }
        );
      }
      return cloud.fetchImpl(input, init);
    };

    const callbackUrl = `${launched.redirectUri}?code=dbx-auth-code-xyz&state=${encodeURIComponent(
      launched.state
    )}`;
    const handled = await useScrivStore
      .getState()
      .handleOAuthCallbackUrl(callbackUrl, oauthFetchMock);

    expect(handled).toBe(true);
    expect(useScrivStore.getState().storageKind).toBe('dropbox');
    expect(useScrivStore.getState().dropboxStatus.connected).toBe(true);
    expect(useScrivStore.getState().dropboxStatus.email).toBe(
      'scrivener.author@dropbox.test'
    );
    expect(useScrivStore.getState().availableDropboxProjects).toHaveLength(1);
    expect(useScrivStore.getState().availableDropboxProjects[0].name).toBe(
      '별빛연대기.scriv'
    );

    const storedSession = loadDropboxAuthSession();
    expect(storedSession?.accessToken).toBe('dbx-initial-access-token');
    expect(storedSession?.refreshToken).toBe('dbx-offline-refresh-token');

    // Simulate expired access token -> ensureValidDropboxAccessToken auto-refreshes via refresh_token
    saveDropboxAuthSession({
      ...storedSession!,
      expiresAt: Date.now() - 10_000,
    });
    const validToken = await ensureValidDropboxAccessToken(oauthFetchMock);
    expect(validToken).toBe('dbx-refreshed-access-token');
    expect(loadDropboxAuthSession()?.accessToken).toBe(
      'dbx-refreshed-access-token'
    );
    expect(loadDropboxAuthSession()?.refreshToken).toBe(
      'dbx-offline-refresh-token'
    );
  });

  it('implements DropboxStorageProvider (listProjects, readScrivx, readDoc, dropbox-api-result server_modified caching, copy_v2 rolling 5 backups in _backup_scrivx, and overwrite upload)', async () => {
    const cloud = createMockDropboxCloud();
    const projectRoot = '/소설작업/별빛연대기.scriv';
    seedKoreanScrivProjectInDropbox(cloud, projectRoot);

    const dbxClient = new DropboxApiClient({
      getAccessToken: async () => 'dbx-token',
      fetchImpl: cloud.fetchImpl,
    });
    const provider = new DropboxStorageProvider(dbxClient);

    // 1. listProjects via files/list_folder
    const projects = await provider.listProjects();
    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({
      name: '별빛연대기.scriv',
      root: projectRoot,
      kind: 'dropbox',
    });

    // 2. readScrivx & readDoc via files/download + dropbox-api-result server_modified extraction
    const scrivxRead = await provider.readScrivx(projectRoot);
    expect(scrivxRead.fileName).toBe('별빛연대기.scrivx');
    expect(scrivxRead.modifiedTime).toBe('2026-11-01T09:00:00Z');
    expect(scrivxRead.xmlContent).toContain('<ScrivenerProject');

    const sheetUuid = 'B1000000-0000-4000-8000-000000000101';
    const docRead = await provider.readDoc(projectRoot, sheetUuid);
    expect(decodeRtfToPlainText(docRead.contentRtf)).toBeTruthy();
    expect(docRead.serverModifiedTimes?.content).toBe('2026-11-01T09:00:00Z');

    // 3. writeScrivx creates copy_v2 rolling backups in _backup_scrivx and prunes beyond 5
    let expectedModTime = scrivxRead.modifiedTime;
    for (let i = 1; i <= 6; i += 1) {
      const writeRes = await provider.writeScrivx(
        projectRoot,
        scrivxRead.xmlContent.replace(
          '</ScrivenerProject>',
          `<!-- rev ${i} --></ScrivenerProject>`
        ),
        {
          createBackup: true,
          expectedServerModifiedTime: expectedModTime,
        }
      );
      expect(writeRes.backupFileName).toMatch(
        /^별빛연대기_backup_\d{8}_\d{6}(?: \(\d+\))?\.scrivx$/
      );
      expectedModTime = writeRes.modifiedTime;
    }

    const copyCalls = cloud.apiLog.filter(
      (c) => c.url === 'https://api.dropboxapi.com/2/files/copy_v2'
    );
    expect(copyCalls).toHaveLength(6);

    const backupEntries = Array.from(cloud.nodes.values()).filter((n) =>
      n.pathLower.startsWith(`${projectRoot.toLowerCase()}/_backup_scrivx/`)
    );
    expect(backupEntries).toHaveLength(5);

    // 4. writeDoc checks get_metadata before upload and throws DropboxConflictError when server_modified is newer
    cloud.putFile(
      `${projectRoot}/Files/Data/${sheetUuid}/content.rtf`,
      encodePlainTextToRtf('PC Scrivener에서 새로 저장한 원고'),
      '2026-11-01T12:30:00Z'
    );

    await expect(
      provider.writeDoc(
        projectRoot,
        sheetUuid,
        { contentRtf: encodePlainTextToRtf('모바일 수정본') },
        { expectedServerModifiedTimes: { content: '2026-11-01T09:00:00Z' } }
      )
    ).rejects.toBeInstanceOf(DropboxConflictError);

    // 5. Open project via store -> verify server_modified timestamps are persisted to IndexedDB offline cache
    saveDropboxAuthSession({
      accessToken: 'dbx-token',
      refreshToken: 'dbx-refresh',
      expiresAt: Date.now() + 3600_000,
      scope: DROPBOX_SCOPES,
      accountId: 'dbid:AAA111',
      email: 'writer@dropbox.test',
    });
    setCustomDropboxClientForTesting(dbxClient);
    await useScrivStore.getState().hydrateFromStorage();

    await useScrivStore.getState().openDropboxProject({
      pathDisplay: projectRoot,
      name: '별빛연대기.scriv',
    });

    await useScrivStore.getState().flushToLocalIndexedDbNow();
    const cachedSnapshot = await loadCachedProject(`dropbox:${projectRoot}`);
    expect(cachedSnapshot?.storageKind).toBe('dropbox');
    expect(cachedSnapshot?.dropboxMapping?.scrivxPath).toBe(
      `${projectRoot}/별빛연대기.scrivx`
    );
    expect(
      cachedSnapshot?.syncItems?.[`${sheetUuid}:content`]?.serverModifiedTime
    ).toBe('2026-11-01T12:30:00Z');
  });

  it('detects remote Dropbox edits via files/get_metadata before saving, opens Smart Conflict Modal, and resolves via split-save without data loss', async () => {
    const cloud = createMockDropboxCloud();
    const projectRoot = '/소설작업/별빛연대기.scriv';
    seedKoreanScrivProjectInDropbox(cloud, projectRoot);

    const dbxClient = new DropboxApiClient({
      getAccessToken: async () => 'dbx-token',
      fetchImpl: cloud.fetchImpl,
    });
    saveDropboxAuthSession({
      accessToken: 'dbx-token',
      refreshToken: 'dbx-refresh',
      expiresAt: Date.now() + 3600_000,
      scope: DROPBOX_SCOPES,
      accountId: 'dbid:AAA222',
      email: 'writer@dropbox.test',
    });
    setCustomDropboxClientForTesting(dbxClient);
    await useScrivStore.getState().hydrateFromStorage();

    await useScrivStore.getState().openDropboxProject({
      pathDisplay: projectRoot,
      name: '별빛연대기.scriv',
    });

    const sheetUuid = useScrivStore.getState().selectedSheetId!;
    expect(sheetUuid).toBeTruthy();

    // Turn off autoSave timer so we control sync flush deterministically
    useScrivStore.getState().updateSettings({ autoSaveEnabled: false });

    // Edit manuscript locally on mobile
    useScrivStore
      .getState()
      .updateSheetContent(sheetUuid, '모바일에서 집필한 소중한 새 문장입니다.');

    // Simulate PC Scrivener modifying the same content.rtf on Dropbox with a newer server_modified
    cloud.putFile(
      `${projectRoot}/Files/Data/${sheetUuid}/content.rtf`,
      encodePlainTextToRtf('Windows PC 스크리브너에서 동시에 수정된 원고입니다.'),
      '2026-11-01T15:00:00Z'
    );

    await useScrivStore.getState().flushSyncQueue();

    // Conflict Guard must block overwrite and expose activeConflict (provider: 'dropbox')
    const conflict = useScrivStore.getState().activeConflict;
    expect(conflict).not.toBeNull();
    expect(conflict?.provider).toBe('dropbox');
    expect(conflict?.remoteServerModifiedTime).toBe('2026-11-01T15:00:00Z');
    expect(useScrivStore.getState().dropboxStatus.syncState).toBe('conflict');

    // Render ConflictResolutionModal and verify Dropbox-specific explanation
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<ConflictResolutionModal />);
    });
    expect(container.textContent).toContain('동기화 충돌 감지');
    expect(container.textContent).toContain('Dropbox');

    // Resolve with Option 1: Recommended Split Save ('split-save')
    await act(async () => {
      await useScrivStore.getState().resolveSyncConflict('split-save');
    });

    expect(useScrivStore.getState().activeConflict).toBeNull();
    expect(useScrivStore.getState().dropboxStatus.syncState).toBe('synced');

    const forkedUuid = useScrivStore.getState().selectedSheetId!;
    expect(forkedUuid).not.toBe(sheetUuid);
    expect(useScrivStore.getState().documents[sheetUuid].content).toBe(
      'Windows PC 스크리브너에서 동시에 수정된 원고입니다.'
    );
    expect(useScrivStore.getState().documents[forkedUuid].content).toBe(
      '모바일에서 집필한 소중한 새 문장입니다.'
    );

    // Verify forked file & rolling backup were uploaded to Dropbox
    const uploadedForkNode = cloud.nodes.get(
      `${projectRoot}/Files/Data/${forkedUuid}/content.rtf`.toLowerCase()
    );
    expect(uploadedForkNode).toBeDefined();
    expect(decodeRtfToPlainText(uploadedForkNode!.content)).toBe(
      '모바일에서 집필한 소중한 새 문장입니다.'
    );

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('starts [프로젝트 저장소] collapsed by default, renders single-column [Google Drive] and [Dropbox] buttons when expanded, and clearly distinguishes [로컬 .scriv], [Google Drive], and [Dropbox] status badges', async () => {
    const cloud = createMockDropboxCloud();
    const dropboxProjectRoot = '/소설작업/별빛연대기.scriv';
    seedKoreanScrivProjectInDropbox(cloud, dropboxProjectRoot);
    const dbxClient = new DropboxApiClient({
      getAccessToken: async () => 'dbx-token',
      fetchImpl: cloud.fetchImpl,
    });
    setCustomDropboxClientForTesting(dbxClient);

    const memFs = new InMemoryLocalFsBackend();
    const localRoot = '/storage/emulated/0/Documents/로컬원고.scriv';
    memFs.seedProject(
      localRoot,
      '로컬원고.scrivx',
      INITIAL_MOCK_SCRIVX_XML,
      INITIAL_MOCK_RAW_FILES
    );
    setCustomLocalStorageProviderForTesting(
      new LocalFileSystemStorageProvider(memFs)
    );

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      useScrivStore.getState().setProjectExplorerOpen(true);
      useScrivStore.getState().setSettingsOpen(true);
      root.render(
        <div>
          <LibraryPane />
          <DriveProjectExplorerModal />
          <SettingsModal />
        </div>
      );
    });

    // 1. Verify Pane 1 [프로젝트 저장소] is collapsed by default, and when expanded places [Google Drive] & [Dropbox] in 1 column (grid-cols-1)
    const drawerToggle = container.querySelector(
      '[data-testid="storage-drawer-toggle"]'
    ) as HTMLButtonElement | null;
    expect(drawerToggle).not.toBeNull();
    expect(drawerToggle?.getAttribute('aria-expanded')).toBe('false');
    expect(
      container.querySelector('[data-testid="sidebar-cloud-projects-section"]')
    ).toBeNull();

    await act(async () => {
      drawerToggle?.click();
    });
    expect(drawerToggle?.getAttribute('aria-expanded')).toBe('true');

    const cloudSection = container.querySelector(
      '[data-testid="sidebar-cloud-projects-section"]'
    );
    expect(cloudSection).not.toBeNull();
    expect(cloudSection?.textContent).toContain('클라우드 프로젝트');

    const googleBtn = container.querySelector(
      '[data-testid="sidebar-google-cloud-btn"]'
    );
    const dropboxBtn = container.querySelector(
      '[data-testid="sidebar-dropbox-cloud-btn"]'
    );
    expect(googleBtn?.textContent?.trim()).toBe('Google Drive');
    expect(dropboxBtn?.textContent?.trim()).toBe('Dropbox');
    expect(googleBtn?.parentElement).toBe(dropboxBtn?.parentElement);
    expect(googleBtn?.parentElement?.className).toContain('grid-cols-1');
    expect(googleBtn?.parentElement?.className).not.toContain('grid-cols-2');

    // Explorer Modal also shows all 3 storage cards
    expect(
      container.querySelector('[data-testid="launcher-card-gdrive"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="launcher-card-dropbox"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="launcher-card-local"]')
    ).not.toBeNull();

    // 2. Verify Mode 1 Badge: [Google Drive]
    const pillGdrive = container.querySelector(
      '[data-testid="project-storage-pill"]'
    );
    expect(pillGdrive?.getAttribute('data-storage-kind')).toBe('gdrive');
    expect(pillGdrive?.textContent).toBe('Google Drive');
    expect(pillGdrive?.querySelector('svg')).not.toBeNull();

    // 3. Verify Mode 2 Badge: [Dropbox]
    saveDropboxAuthSession({
      accessToken: 'dbx-token',
      refreshToken: 'dbx-refresh',
      expiresAt: Date.now() + 3600_000,
      scope: DROPBOX_SCOPES,
      accountId: 'dbid:AAA333',
      email: 'author@dropbox.com',
    });
    await act(async () => {
      await useScrivStore.getState().hydrateFromStorage();
      await useScrivStore.getState().openDropboxProject({
        pathDisplay: dropboxProjectRoot,
        name: '별빛연대기.scriv',
      });
    });

    const pillDropbox = container.querySelector(
      '[data-testid="project-storage-pill"]'
    );
    const modeBadgeDropbox = container.querySelector(
      '[data-testid="storage-mode-badge"]'
    );
    expect(pillDropbox?.getAttribute('data-storage-kind')).toBe('dropbox');
    expect(pillDropbox?.textContent).toBe('Dropbox');
    expect(pillDropbox?.querySelector('svg')).not.toBeNull();
    expect(modeBadgeDropbox?.getAttribute('data-storage-kind')).toBe('dropbox');
    expect(modeBadgeDropbox?.textContent).toContain('author@dropbox.com');

    // 4. Verify Mode 3 Badge: [로컬 .scriv]
    await act(async () => {
      await useScrivStore.getState().openLocalFolderByPath(localRoot);
    });

    const pillLocal = container.querySelector(
      '[data-testid="project-storage-pill"]'
    );
    const modeBadgeLocal = container.querySelector(
      '[data-testid="storage-mode-badge"]'
    );
    expect(pillLocal?.getAttribute('data-storage-kind')).toBe('local');
    expect(pillLocal?.textContent).toBe('로컬 .scriv');
    expect(pillLocal?.querySelector('svg')).not.toBeNull();
    expect(modeBadgeLocal?.getAttribute('data-storage-kind')).toBe('local');
    expect(modeBadgeLocal?.textContent).toContain('내 기기 로컬 모드');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
