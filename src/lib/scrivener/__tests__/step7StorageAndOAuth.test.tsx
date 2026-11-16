import { act } from 'react';
import { createRoot } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import type {
  EntryMetadata,
  EntryMetadataWithUri,
  FsUri,
  OpenDirPickerOptions,
} from 'tauri-plugin-android-fs-api';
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
  ANDROID_LOCAL_DIR_PICKER_OPTIONS,
  ANDROID_SAF_ROOTS_STORAGE_KEY,
  AndroidSafApiAdapter,
  classifyAndroidSafUriOrigin,
  clearRecentLocalProjects,
  DisallowedNonLocalUriError,
  GoogleDriveStorageProvider,
  InMemoryLocalFsBackend,
  loadPersistedSafRoots,
  loadRecentLocalProjects,
  LocalFileSystemStorageProvider,
  normalizePickedAndroidPath,
  recordRecentLocalProject,
  TauriPluginFsBackend,
} from '../../storage';
import { clearAllOfflineCachesFromDb } from '../../db';
import { decodeRtfToPlainText } from '../rtfCodec';
import {
  setCustomDriveClientForTesting,
  setCustomLocalStorageProviderForTesting,
  useScrivStore,
} from '../../../store/useScrivStore';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * In-memory Android SAF (`ACTION_OPEN_DOCUMENT_TREE` + `DocumentFile` tree) simulator
 * that faithfully reproduces Android's `createNewFile` `(1)` suffix behavior on collision
 * so we verify `TauriPluginFsBackend` overwrites existing files in place via `writeTextFile`.
 */
function createMockAndroidSafAdapter() {
  interface SafNode {
    uri: FsUri;
    name: string;
    kind: 'Dir' | 'File';
    mimeType: string;
    parentUri: string | null;
    content: string;
    lastModified: Date;
  }

  const nodes = new Map<string, SafNode>();
  let nextPickedTreeUri: FsUri | null = null;
  let lastPickerOptions: OpenDirPickerOptions | undefined;
  const persistedUris = new Set<string>();
  let seq = 1;

  const makeFsUri = (docPath: string, topTreePath: string): FsUri => ({
    uri: `content://com.android.externalstorage.documents/tree/${encodeURIComponent(
      `primary:${topTreePath}`
    )}/document/${encodeURIComponent(`primary:${docPath}`)}`,
    documentTopTreeUri: `content://com.android.externalstorage.documents/tree/${encodeURIComponent(
      `primary:${topTreePath}`
    )}`,
  });

  const addDir = (
    docPath: string,
    topTreePath: string,
    parentUri: string | null
  ): FsUri => {
    const fsUri = makeFsUri(docPath, topTreePath);
    const parts = docPath.split('/');
    const name = parts[parts.length - 1] || docPath;
    nodes.set(fsUri.uri, {
      uri: fsUri,
      name,
      kind: 'Dir',
      mimeType: 'vnd.android.document/directory',
      parentUri,
      content: '',
      lastModified: new Date(),
    });
    return fsUri;
  };

  const addFile = (
    docPath: string,
    topTreePath: string,
    parentUri: string,
    mimeType: string,
    content: string
  ): FsUri => {
    const fsUri = makeFsUri(docPath, topTreePath);
    const parts = docPath.split('/');
    const name = parts[parts.length - 1] || docPath;
    nodes.set(fsUri.uri, {
      uri: fsUri,
      name,
      kind: 'File',
      mimeType,
      parentUri,
      content,
      lastModified: new Date(),
    });
    return fsUri;
  };

  const listChildrenOf = (dirUriStr: string): SafNode[] =>
    Array.from(nodes.values()).filter((n) => n.parentUri === dirUriStr);

  const adapter: AndroidSafApiAdapter = {
    isAndroid: () => true,
    showOpenDirPicker: async (options) => {
      lastPickerOptions = options;
      return nextPickedTreeUri;
    },
    persistPickerUriPermission: async (uri) => {
      persistedUris.add(uri.uri);
    },
    getName: async (uri) => {
      const n = nodes.get(uri.uri);
      if (!n) throw new Error(`Missing SAF node: ${uri.uri}`);
      return n.name;
    },
    getMetadata: async (uri): Promise<EntryMetadata> => {
      const n = nodes.get(uri.uri);
      if (!n) throw new Error(`Missing SAF node: ${uri.uri}`);
      if (n.kind === 'Dir') {
        return { type: 'Dir', name: n.name, lastModified: n.lastModified };
      }
      return {
        type: 'File',
        name: n.name,
        lastModified: n.lastModified,
        byteLength: n.content.length,
        mimeType: n.mimeType,
      };
    },
    readDir: async (uri): Promise<EntryMetadataWithUri[]> => {
      const n = nodes.get(uri.uri);
      if (!n || n.kind !== 'Dir') {
        throw new Error(`Not a SAF directory: ${uri.uri}`);
      }
      return listChildrenOf(uri.uri).map((child) =>
        child.kind === 'Dir'
          ? {
              type: 'Dir',
              name: child.name,
              lastModified: child.lastModified,
              uri: child.uri,
            }
          : {
              type: 'File',
              name: child.name,
              lastModified: child.lastModified,
              byteLength: child.content.length,
              mimeType: child.mimeType,
              uri: child.uri,
            }
      );
    },
    createDir: async (baseDirUri, relativePath) => {
      const baseNode = nodes.get(baseDirUri.uri);
      if (!baseNode || baseNode.kind !== 'Dir') {
        throw new Error(`Invalid SAF base dir: ${baseDirUri.uri}`);
      }
      let current: SafNode = baseNode;
      const segments = relativePath.split('/').filter(Boolean);
      for (const seg of segments) {
        const existing: SafNode | undefined = listChildrenOf(current.uri.uri).find(
          (c) => c.kind === 'Dir' && c.name === seg
        );
        if (existing) {
          current = existing;
        } else {
          seq += 1;
          const childUri: FsUri = {
            uri: `${current.uri.uri}%2F${encodeURIComponent(seg)}_${seq}`,
            documentTopTreeUri: baseDirUri.documentTopTreeUri,
          };
          const created: SafNode = {
            uri: childUri,
            name: seg,
            kind: 'Dir',
            mimeType: 'vnd.android.document/directory',
            parentUri: current.uri.uri,
            content: '',
            lastModified: new Date(),
          };
          nodes.set(childUri.uri, created);
          current = created;
        }
      }
      return current.uri;
    },
    createNewFile: async (baseDirUri, relativePath, mimeType) => {
      const segments = relativePath.split('/').filter(Boolean);
      const rawName = segments.pop()!;
      const dirUri =
        segments.length > 0
          ? await adapter.createDir(baseDirUri, segments.join('/'))
          : baseDirUri;

      // Reproduce Android SAF DocumentFile.createFile duplicate suffix behavior `(1)`!
      const siblings = listChildrenOf(dirUri.uri);
      const finalName = siblings.some((s) => s.name === rawName)
        ? `${rawName} (1)`
        : rawName;

      seq += 1;
      const fileUri: FsUri = {
        uri: `${dirUri.uri}%2F${encodeURIComponent(finalName)}_${seq}`,
        documentTopTreeUri: baseDirUri.documentTopTreeUri,
      };
      nodes.set(fileUri.uri, {
        uri: fileUri,
        name: finalName,
        kind: 'File',
        mimeType: mimeType ?? 'text/plain',
        parentUri: dirUri.uri,
        content: '',
        lastModified: new Date(),
      });
      return fileUri;
    },
    readTextFile: async (uri) => {
      const n = nodes.get(uri.uri);
      if (!n || n.kind !== 'File') {
        throw new Error(`Missing SAF file: ${uri.uri}`);
      }
      return n.content;
    },
    writeTextFile: async (uri, data) => {
      const n = nodes.get(uri.uri);
      if (!n || n.kind !== 'File') {
        throw new Error(`Cannot write non-existent SAF file: ${uri.uri}`);
      }
      n.content = data;
      n.lastModified = new Date();
    },
    removeFile: async (uri) => {
      nodes.delete(uri.uri);
    },
    removeDirAll: async (uri) => {
      const removeRec = (targetUri: string) => {
        for (const child of listChildrenOf(targetUri)) {
          removeRec(child.uri.uri);
        }
        nodes.delete(targetUri);
      };
      removeRec(uri.uri);
    },
  };

  return {
    adapter,
    persistedUris,
    getLastPickerOptions: () => lastPickerOptions,
    setNextPickedTree: (uri: FsUri | null) => {
      nextPickedTreeUri = uri;
    },
    seedEmptyFolder: (topRelPath: string): FsUri =>
      addDir(topRelPath, topRelPath, null),
    seedScrivFolder: (topRelPath: string, scrivxName: string): FsUri => {
      const root = addDir(topRelPath, topRelPath, null);
      addFile(
        `${topRelPath}/${scrivxName}`,
        topRelPath,
        root.uri,
        'application/xml',
        INITIAL_MOCK_SCRIVX_XML
      );
      const filesDir = addDir(`${topRelPath}/Files`, topRelPath, root.uri);
      const dataDir = addDir(
        `${topRelPath}/Files/Data`,
        topRelPath,
        filesDir.uri
      );
      for (const [uuid, raw] of Object.entries(INITIAL_MOCK_RAW_FILES)) {
        const uDir = addDir(
          `${topRelPath}/Files/Data/${uuid}`,
          topRelPath,
          dataDir.uri
        );
        if (raw.contentRtf) {
          addFile(
            `${topRelPath}/Files/Data/${uuid}/content.rtf`,
            topRelPath,
            uDir.uri,
            'application/rtf',
            raw.contentRtf
          );
        }
        if (raw.synopsisTxt) {
          addFile(
            `${topRelPath}/Files/Data/${uuid}/synopsis.txt`,
            topRelPath,
            uDir.uri,
            'text/plain',
            raw.synopsisTxt
          );
        }
        if (raw.notesRtf) {
          addFile(
            `${topRelPath}/Files/Data/${uuid}/notes.rtf`,
            topRelPath,
            uDir.uri,
            'application/rtf',
            raw.notesRtf
          );
        }
      }
      return root;
    },
  };
}

describe('Step 7: Unified StorageProvider, Built-in PKCE/DeepLink OAuth & Direct Local .scriv Folder I/O', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    clearGoogleAuthSession();
    stopSilentTokenRefresh();
    clearRecentLocalProjects();
    resetDemoDriveCloud();
    setCustomDriveClientForTesting(null);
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

    it('opens true Android SAF Folder Picker (showOpenDirPicker), persists URI permissions, overwrites files in place without (1) duplicates, and initializes empty folders', async () => {
      const mockSaf = createMockAndroidSafAdapter();
      const seededTree = mockSaf.seedScrivFolder(
        'Documents/MobileNovel.scriv',
        'MobileNovel.scrivx'
      );
      mockSaf.setNextPickedTree(seededTree);

      const safBackend = new TauriPluginFsBackend(mockSaf.adapter);
      const safProvider = new LocalFileSystemStorageProvider(safBackend);
      setCustomLocalStorageProviderForTesting(safProvider);

      // 1) Pick existing .scriv folder on Android SAF -> returns virtual `saf:///Documents/MobileNovel.scriv`
      const opened = await useScrivStore.getState().pickAndOpenLocalFolder();
      expect(opened).toBe(true);
      expect(mockSaf.getLastPickerOptions()).toEqual(
        ANDROID_LOCAL_DIR_PICKER_OPTIONS
      );
      expect(mockSaf.getLastPickerOptions()).toEqual({
        localOnly: true,
        initialLocation: { type: 'VolumeTop' },
      });
      expect(useScrivStore.getState().storageKind).toBe('local');
      expect(useScrivStore.getState().localProjectRoot).toBe(
        'saf:///Documents/MobileNovel.scriv'
      );
      expect(mockSaf.persistedUris.has(seededTree.uri)).toBe(true);
      expect(
        loadPersistedSafRoots()['saf:///Documents/MobileNovel.scriv']?.uri
      ).toBe(seededTree.uri);

      // 2) Edit existing sheet twice -> overwrites content.rtf in place (never creates `content.rtf (1)`)
      const sheetId = useScrivStore.getState().selectedSheetId!;
      useScrivStore
        .getState()
        .updateSheetContent(sheetId, '모바일 SAF 폴더 선택 1차 저장');
      await useScrivStore.getState().flushLocalDiskWrites();
      useScrivStore
        .getState()
        .updateSheetContent(sheetId, '모바일 SAF 폴더 선택 2차 덮어쓰기');
      await useScrivStore.getState().flushLocalDiskWrites();

      const uuidEntries = await safBackend.readDir(
        `saf:///Documents/MobileNovel.scriv/Files/Data/${sheetId}`
      );
      expect(
        uuidEntries.filter((e) => e.name.startsWith('content.rtf'))
      ).toHaveLength(1);
      const savedRtf = await safBackend.readTextFile(
        `saf:///Documents/MobileNovel.scriv/Files/Data/${sheetId}/content.rtf`
      );
      expect(decodeRtfToPlainText(savedRtf)).toBe(
        '모바일 SAF 폴더 선택 2차 덮어쓰기'
      );

      // 3) Simulate app restart with fresh backend instance -> reopens persisted SAF folder in one tap!
      const restartedProvider = new LocalFileSystemStorageProvider(
        new TauriPluginFsBackend(mockSaf.adapter)
      );
      setCustomLocalStorageProviderForTesting(restartedProvider);
      await useScrivStore
        .getState()
        .openLocalFolderByPath('saf:///Documents/MobileNovel.scriv');
      expect(useScrivStore.getState().documents[sheetId].content).toBe(
        '모바일 SAF 폴더 선택 2차 덮어쓰기'
      );

      // 4) User picks a brand-new EMPTY folder in Android SAF Folder Picker -> initializes clean .scriv project!
      const emptyTree = mockSaf.seedEmptyFolder('Download/BrandNewStory.scriv');
      mockSaf.setNextPickedTree(emptyTree);
      const openedEmpty = await useScrivStore
        .getState()
        .pickAndOpenLocalFolder();
      expect(openedEmpty).toBe(true);
      expect(useScrivStore.getState().projectName).toBe('BrandNewStory.scriv');
      expect(
        await safBackend.exists(
          'saf:///Download/BrandNewStory.scriv/BrandNewStory.scrivx'
        )
      ).toBe(true);
    });

    it('enforces internal-storage localOnly picker options, blocks Google Drive / external cloud SAF URIs at the source, and purges stale cloud SAF roots', async () => {
      expect(
        classifyAndroidSafUriOrigin(
          'content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FBook.scriv'
        )
      ).toBe('local');
      expect(
        classifyAndroidSafUriOrigin(
          'content://com.android.providers.downloads.documents/tree/raw%3A%2Fstorage%2Femulated%2F0%2FDownload%2FBook.scriv'
        )
      ).toBe('local');
      expect(
        classifyAndroidSafUriOrigin(
          'content://com.google.android.apps.docs.storage/tree/acc%3D1%3Bdoc%3Dfolder123'
        )
      ).toBe('google-drive');
      expect(
        classifyAndroidSafUriOrigin(
          'content://com.google.android.apps.docs.storage.legacy/tree/acc%3D1%3Bdoc%3Dfolder123'
        )
      ).toBe('google-drive');
      expect(
        classifyAndroidSafUriOrigin(
          'content://com.microsoft.skydrive.content.StorageAccessProvider/tree/root'
        )
      ).toBe('external-cloud');

      const mockSaf = createMockAndroidSafAdapter();
      const safBackend = new TauriPluginFsBackend(mockSaf.adapter);
      const safProvider = new LocalFileSystemStorageProvider(safBackend);
      setCustomLocalStorageProviderForTesting(safProvider);

      // 1) OEM picker ignores `localOnly: true` and returns a Google Drive virtual tree URI -> rejected immediately!
      const googleDriveSafUri: FsUri = {
        uri: 'content://com.google.android.apps.docs.storage/tree/acc%3D1%3Bdoc%3DscrivFolderId/document/acc%3D1%3Bdoc%3DscrivFolderId',
        documentTopTreeUri:
          'content://com.google.android.apps.docs.storage/tree/acc%3D1%3Bdoc%3DscrivFolderId',
      };
      mockSaf.setNextPickedTree(googleDriveSafUri);

      await expect(
        useScrivStore.getState().pickAndOpenLocalFolder()
      ).rejects.toBeInstanceOf(DisallowedNonLocalUriError);
      expect(mockSaf.getLastPickerOptions()).toEqual({
        localOnly: true,
        initialLocation: { type: 'VolumeTop' },
      });
      expect(mockSaf.persistedUris.has(googleDriveSafUri.uri)).toBe(false);
      expect(Object.keys(loadPersistedSafRoots())).toHaveLength(0);

      // 2) External cloud provider (OneDrive) is also rejected
      const oneDriveSafUri: FsUri = {
        uri: 'content://com.microsoft.skydrive.content.StorageAccessProvider/tree/skyFolder1',
        documentTopTreeUri:
          'content://com.microsoft.skydrive.content.StorageAccessProvider/tree/skyFolder1',
      };
      mockSaf.setNextPickedTree(oneDriveSafUri);
      await expect(
        useScrivStore.getState().pickAndOpenLocalFolder()
      ).rejects.toMatchObject({
        name: 'DisallowedNonLocalUriError',
        reason: 'external-cloud',
      });
      expect(mockSaf.persistedUris.has(oneDriveSafUri.uri)).toBe(false);

      // 3) Previously persisted Google Drive SAF root in localStorage + recentLocalProjects is blocked & purged
      window.localStorage.setItem(
        ANDROID_SAF_ROOTS_STORAGE_KEY,
        JSON.stringify({
          'saf:///CloudGhost.scriv': googleDriveSafUri,
        })
      );
      recordRecentLocalProject({
        path: 'saf:///CloudGhost.scriv',
        name: 'CloudGhost.scriv',
        scrivxFileName: 'CloudGhost.scrivx',
      });
      expect(loadRecentLocalProjects()).toHaveLength(1);

      await expect(
        useScrivStore.getState().openLocalFolderByPath('saf:///CloudGhost.scriv')
      ).rejects.toMatchObject({
        name: 'DisallowedNonLocalUriError',
        reason: 'google-drive',
      });
      expect(loadPersistedSafRoots()['saf:///CloudGhost.scriv']).toBeUndefined();
      expect(loadRecentLocalProjects()).toHaveLength(0);

      // 4) UI Modal surfaces localized Google Drive block guidance when user tries to pick Google Drive in Local Mode
      mockSaf.setNextPickedTree(googleDriveSafUri);
      useScrivStore.setState({ isProjectExplorerOpen: true });
      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      await act(async () => {
        root.render(<DriveProjectExplorerModal />);
      });

      const pickLocalBtn = Array.from(container.querySelectorAll('button')).find(
        (btn) => btn.textContent?.includes('기기에서 .scriv 폴더 열기')
      );
      expect(pickLocalBtn).toBeTruthy();
      await act(async () => {
        pickLocalBtn!.click();
      });
      expect(container.textContent).toContain(
        'Google Drive 앱 경로는 로컬 저장소 열기에서 사용할 수 없습니다'
      );

      await act(async () => {
        root.unmount();
      });
      container.remove();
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

    it('browses Google Drive folders interactively, discovers non-.scriv folders containing .scrivx, and initializes empty Drive folders when selected', async () => {
      const client = new GoogleDriveApiClient({
        getAccessToken: async () => 'demo-token',
        fetchImpl: demoDriveFetch,
      });
      setCustomDriveClientForTesting(client);

      // 1) Create a nested folder without `.scriv` suffix containing a `.scrivx` file -> discovered by listScrivProjects!
      const parentWorkspace = await client.createFolder('집필 작업실', 'root');
      const customNamedFolder = await client.createFolder(
        '겨울 정원의 기록',
        parentWorkspace.id
      );
      await client.createMultipartFile({
        name: '겨울 정원의 기록.scrivx',
        parentId: customNamedFolder.id,
        mimeType: 'application/xml',
        content: INITIAL_MOCK_SCRIVX_XML,
      });

      const discovered = await client.listScrivProjects();
      expect(discovered.some((p) => p.id === customNamedFolder.id)).toBe(true);

      // 2) Browse root folders via listDriveFolders -> sees '집필 작업실'
      const rootFolders = await client.listDriveFolders('root');
      expect(rootFolders.some((f) => f.id === parentWorkspace.id)).toBe(true);
      const innerFolders = await client.listDriveFolders(parentWorkspace.id);
      expect(innerFolders.some((f) => f.id === customNamedFolder.id)).toBe(
        true
      );

      // 3) Render DriveProjectExplorerModal, open [+ 드라이브에서 폴더 직접 선택], create/select an empty folder!
      const emptyCloudFolder = await client.createFolder(
        '새 클라우드 장편.scriv',
        parentWorkspace.id
      );
      useScrivStore.getState().setProjectExplorerOpen(true);

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);

      await act(async () => {
        root.render(<DriveProjectExplorerModal />);
      });

      const openPickerBtn = container.querySelector(
        '[data-testid="open-gdrive-folder-picker-btn"]'
      ) as HTMLButtonElement | null;
      expect(openPickerBtn).not.toBeNull();

      await act(async () => {
        openPickerBtn!.click();
      });

      const pickerPanel = container.querySelector(
        '[data-testid="gdrive-folder-picker-panel"]'
      );
      expect(pickerPanel).not.toBeNull();
      expect(pickerPanel?.textContent).toContain('집필 작업실');

      // Open the newly created empty cloud folder directly -> initializes .scrivx + Files/Data!
      await act(async () => {
        await useScrivStore.getState().openDriveProject({
          id: emptyCloudFolder.id,
          name: emptyCloudFolder.name,
        });
      });

      expect(useScrivStore.getState().storageKind).toBe('gdrive');
      expect(useScrivStore.getState().projectName).toBe(
        '새 클라우드 장편.scriv'
      );
      expect(useScrivStore.getState().driveMapping?.scrivxFileName).toBe(
        '새 클라우드 장편.scrivx'
      );

      await act(async () => {
        root.unmount();
      });
      container.remove();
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
                user: { emailAddress: 'author.pkce@binderxl.io' },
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
        'author.pkce@binderxl.io'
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

    it('uses pure Public OAuth 2.0 + PKCE (com.xl1004.xlbinder:/oauth2redirect, zero client_secret) on Android and exposes zero secret input fields in UI', async () => {
      // Even if a stale Desktop secret existed in vault, Android runtime MUST omit client_secret completely
      saveGoogleOAuthCredentials({
        clientId: '1122334455-androidpub.apps.googleusercontent.com',
        clientSecret: 'GOCSPX-stale-desktop-secret',
      });

      const androidEnvConfig = getBuiltInGoogleOAuthConfig(
        {
          VITE_GOOGLE_CLIENT_ID: 'desktop-id.apps.googleusercontent.com',
          VITE_GOOGLE_ANDROID_CLIENT_ID:
            'android-ci-id.apps.googleusercontent.com',
          VITE_GOOGLE_OAUTH_REDIRECT_URI: 'scrivulysses://oauth/callback',
        },
        { isAndroid: true }
      );
      expect(androidEnvConfig.nativeRedirectUri).toBe(
        'com.xl1004.xlbinder:/oauth2redirect'
      );
      expect(androidEnvConfig.clientSecret).toBeUndefined();

      saveGoogleOAuthCredentials({ clientId: '' });
      const pureCiAndroidConfig = getBuiltInGoogleOAuthConfig(
        {
          VITE_GOOGLE_CLIENT_ID: 'desktop-id.apps.googleusercontent.com',
          VITE_GOOGLE_ANDROID_CLIENT_ID:
            'android-ci-id.apps.googleusercontent.com',
        },
        { isAndroid: true }
      );
      expect(pureCiAndroidConfig.clientId).toBe(
        'android-ci-id.apps.googleusercontent.com'
      );

      saveGoogleOAuthCredentials({
        clientId: '1122334455-androidpub.apps.googleusercontent.com',
      });

      window.__SCRIV_ANDROID_UI__ = {};
      try {
        let openedAndroidBrowserUrl = '';
        const launched = await useScrivStore
          .getState()
          .startOneClickGoogleLogin({
            isAndroidRuntime: true,
            openExternalUrl: async (url) => {
              openedAndroidBrowserUrl = url;
            },
          });

        expect(launched.redirectUri).toBe(
          'com.xl1004.xlbinder:/oauth2redirect'
        );
        const parsedAuth = new URL(openedAndroidBrowserUrl);
        expect(parsedAuth.searchParams.get('redirect_uri')).toBe(
          'com.xl1004.xlbinder:/oauth2redirect'
        );

        const tokenBodies: string[] = [];
        const mockAndroidFetch = vi.fn(
          async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = typeof input === 'string' ? input : input.toString();
            if (url === 'https://oauth2.googleapis.com/token') {
              const bodyStr = String(init?.body ?? '');
              tokenBodies.push(bodyStr);
              const params = new URLSearchParams(bodyStr);
              if (params.get('grant_type') === 'refresh_token') {
                return new Response(
                  JSON.stringify({
                    access_token: 'ya29.android-refreshed-public',
                    expires_in: 3600,
                  }),
                  { status: 200 }
                );
              }
              return new Response(
                JSON.stringify({
                  access_token: 'ya29.android-initial-public',
                  refresh_token: '1//android-public-refresh',
                  expires_in: 3600,
                  scope: 'https://www.googleapis.com/auth/drive',
                }),
                { status: 200 }
              );
            }
            if (url.includes('/drive/v3/about')) {
              return new Response(
                JSON.stringify({
                  user: { emailAddress: 'mobile.writer@binderxl.io' },
                }),
                { status: 200 }
              );
            }
            return demoDriveFetch(input, init);
          }
        ) as unknown as typeof fetch;

        const androidCallback = `com.xl1004.xlbinder:/oauth2redirect?code=android_pkce_code_909&state=${encodeURIComponent(
          launched.state
        )}`;
        const handled = await useScrivStore
          .getState()
          .handleOAuthCallbackUrl(androidCallback, mockAndroidFetch);
        expect(handled).toBe(true);
        expect(tokenBodies[0]).toContain(
          'redirect_uri=com.xl1004.xlbinder%3A%2Foauth2redirect'
        );
        expect(tokenBodies[0]).toContain('code_verifier=');
        expect(tokenBodies[0]).not.toContain('client_secret');

        // Silent refresh on Android MUST also omit client_secret
        const session = loadGoogleAuthSession()!;
        saveGoogleAuthSession({
          ...session,
          expiresAt: Date.now() + 5_000,
        });
        const refreshed = await ensureValidAccessToken(mockAndroidFetch);
        expect(refreshed).toBe('ya29.android-refreshed-public');
        expect(tokenBodies[1]).not.toContain('client_secret');
      } finally {
        delete window.__SCRIV_ANDROID_UI__;
      }

      // Verify DriveProjectExplorerModal renders ZERO password / Client Secret inputs
      useScrivStore.getState().disconnectGoogleDrive();
      useScrivStore.getState().setProjectExplorerOpen(true);
      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      try {
        await act(async () => {
          root.render(<DriveProjectExplorerModal />);
        });
        const buttons = Array.from(container.querySelectorAll('button'));
        const toggleClientIdBtn = buttons.find((b) =>
          b.textContent?.includes('클라이언트 ID 직접 입력')
        );
        expect(toggleClientIdBtn).toBeTruthy();
        await act(async () => {
          toggleClientIdBtn?.click();
        });
        expect(container.querySelectorAll('input[type="password"]')).toHaveLength(
          0
        );
      } finally {
        await act(async () => {
          root.unmount();
        });
        container.remove();
      }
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

      const drawerToggle = container.querySelector(
        '[data-testid="storage-drawer-toggle"]'
      ) as HTMLButtonElement | null;
      expect(drawerToggle?.getAttribute('aria-expanded')).toBe('false');
      await act(async () => {
        drawerToggle?.click();
      });
      expect(drawerToggle?.getAttribute('aria-expanded')).toBe('true');
      expect(container.textContent).toContain('최근 열어본 로컬 프로젝트');

      await act(async () => {
        root.unmount();
      });
      container.remove();
    });

    it('registers Tauri v2 android-fs SAF Folder Picker, dialog, opener, shell, deep-link, and full fs permissions in tauri.conf.json & capabilities/default.json', () => {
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
      expect(tauriConf.plugins?.['deep-link']?.mobile?.[1]?.scheme).toContain(
        'com.xl1004.xlbinder'
      );
      expect(
        tauriConf.plugins?.['deep-link']?.mobile?.[1]?.pathPrefix
      ).toContain('/oauth2redirect');

      const cargoToml = fs.readFileSync(
        path.join(rootDir, 'src-tauri/Cargo.toml'),
        'utf-8'
      );
      expect(cargoToml).toContain('tauri-plugin-android-fs = "=30.2.0"');

      const cap = JSON.parse(
        fs.readFileSync(
          path.join(rootDir, 'src-tauri/capabilities/default.json'),
          'utf-8'
        )
      ) as {
        permissions: Array<string | { identifier: string }>;
      };

      const requiredPerms = [
        'android-fs:default',
        'android-fs:allow-show-open-dir-picker',
        'android-fs:allow-persist-picker-uri-permission',
        'android-fs:allow-read-dir',
        'android-fs:allow-create-dir',
        'android-fs:allow-create-new-file',
        'android-fs:allow-read-text-file',
        'android-fs:allow-write-text-file',
        'dialog:allow-open',
        'opener:default',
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
      expect(cap.permissions).not.toContain('shell:allow-open');

      expect(
        cap.permissions.some(
          (p) => typeof p === 'object' && p.identifier === 'opener:allow-open-url'
        )
      ).toBe(true);

      expect(fs.existsSync(path.join(rootDir, '.env.example'))).toBe(true);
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
      const {
        patchAndroidManifestContent,
        patchMainActivityContent,
        patchProguardRulesContent,
      } = (await import(
        patcherModulePath
      )) as {
        patchAndroidManifestContent: (
          xml: string,
          options?: { googleClientId?: string; appLinkHost?: string }
        ) => string;
        patchMainActivityContent: (kt: string) => string;
        patchProguardRulesContent: (rules: string) => string;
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

      const patchedOnce = patchAndroidManifestContent(sampleTauriManifest, {
        googleClientId: '1234567890-androidapp.apps.googleusercontent.com',
      });
      expect(patchedOnce).toContain('READ_EXTERNAL_STORAGE');
      expect(patchedOnce).toContain('WRITE_EXTERNAL_STORAGE');
      expect(patchedOnce).not.toContain('MANAGE_EXTERNAL_STORAGE');
      expect(patchedOnce).toContain('<queries>');
      expect(patchedOnce).toContain('android:scheme="https"');
      expect(patchedOnce).not.toContain('android:requestLegacyExternalStorage');
      expect(patchedOnce).toContain('android:allowBackup="false"');
      expect(patchedOnce).toContain('android:launchMode="singleTask"');
      expect(patchedOnce).toContain('android:scheme="scrivulysses"');
      expect(patchedOnce).toContain('android:pathPrefix="/callback"');
      expect(patchedOnce).toContain('android:scheme="com.xl1004.xlbinder"');
      expect(patchedOnce).toContain('android:pathPrefix="/oauth2redirect"');
      expect(patchedOnce).toContain(
        'android:scheme="com.googleusercontent.apps.1234567890-androidapp"'
      );

      // Running a second time must be 100% idempotent
      const patchedTwice = patchAndroidManifestContent(patchedOnce, {
        googleClientId: '1234567890-androidapp.apps.googleusercontent.com',
      });
      expect(patchedTwice).toBe(patchedOnce);

      // MainActivity.kt edge-to-edge WindowInsets (status bar + Galaxy 3-button nav bar + IME)
      const sampleTauriMainActivity = `package com.xl1004.xlbinder

import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }
}
`;
      const activityOnce = patchMainActivityContent(sampleTauriMainActivity);
      expect(activityOnce).toContain('package com.xl1004.xlbinder');
      expect(activityOnce).toContain(
        'WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()'
      );
      expect(activityOnce).toContain('WindowInsetsCompat.Type.ime()');
      expect(activityOnce).toContain('max(bars.bottom, ime.bottom)');
      expect(activityOnce).toContain('WindowInsetsCompat.CONSUMED');
      expect(activityOnce).toContain('isAppearanceLightStatusBars = !isDarkTheme');
      expect(activityOnce).toContain(
        'isAppearanceLightNavigationBars = !isDarkTheme'
      );
      expect(activityOnce).toContain(
        'webView.addJavascriptInterface(SystemBarBridge(), "__SCRIV_ANDROID_UI__")'
      );
      expect(activityOnce).toContain('override fun onNewIntent(intent: Intent)');
      expect(activityOnce).toContain('fun consumePendingOAuthRedirect(): String?');
      expect(patchMainActivityContent(activityOnce)).toBe(activityOnce);

      // ProGuard rules keep @JavascriptInterface methods under R8 release optimization
      const proguardOnce = patchProguardRulesContent('# Default rules\n');
      expect(proguardOnce).toContain('@android.webkit.JavascriptInterface <methods>;');
      expect(patchProguardRulesContent(proguardOnce)).toBe(proguardOnce);
    });

    it('synchronizes Android native system bar surface & icon contrast with active theme and mobile pane', async () => {
      const calls: Array<{ colorHex: string; isDarkTheme: boolean }> = [];
      window.__SCRIV_ANDROID_UI__ = {
        setSystemBarStyle: (colorHex, isDarkTheme) => {
          calls.push({ colorHex, isDarkTheme });
        },
      };

      const { derivePaneSurfaces, syncMobilePaneSystemBars } = await import(
        '../../../utils/themeCssVars'
      );
      const expectedLightLibrary =
        derivePaneSurfaces('#FBFBF9').librarySurface;

      syncMobilePaneSystemBars(
        {
          fontId: 'pretendard',
          fontSize: 17,
          lineHeight: 1.85,
          paragraphSpacing: 14,
          textIndent: 0,
          editorPaddingX: 48,
          backgroundColor: '#FBFBF9',
          textColor: '#1D1E20',
          accentColor: '#6DBBCA',
        },
        'library',
        true
      );
      expect(calls[calls.length - 1]).toEqual({
        colorHex: expectedLightLibrary,
        isDarkTheme: false,
      });

      syncMobilePaneSystemBars(
        {
          fontId: 'pretendard',
          fontSize: 17,
          lineHeight: 1.85,
          paragraphSpacing: 14,
          textIndent: 0,
          editorPaddingX: 48,
          backgroundColor: '#1B1C1F',
          textColor: '#E5E7EB',
          accentColor: '#6E9CA6',
        },
        'editor',
        true
      );
      expect(calls[calls.length - 1]).toEqual({
        colorHex: '#1B1C1F',
        isDarkTheme: true,
      });

      delete window.__SCRIV_ANDROID_UI__;
    });
  });
});
