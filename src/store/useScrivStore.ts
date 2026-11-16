import { create } from 'zustand';
import {
  BinderItem,
  ConflictResolutionStrategy,
  DesktopLayoutMode,
  DEFAULT_AUTO_SAVE_INTERVAL_SEC,
  detectDeviceLocale,
  DocumentData,
  DropboxAccountStatus,
  DropboxProjectMapping,
  DropboxScrivFolderSummary,
  DriveProjectMapping,
  DriveScrivFolderSummary,
  EditorSettings,
  GoogleDriveAccountStatus,
  InlineFormatSpan,
  LanguagePreference,
  MobilePane,
  normalizeAutoSaveIntervalSec,
  normalizeLanguagePreference,
  RecentLocalProject,
  SplitDirection,
  SplitPaneSlot,
  StorageBackendKind,
  SyncConflictInfo,
  SyncItemKind,
  SyncItemRecord,
} from '../types/scrivener';
import {
  EMPTY_BINDER,
  EMPTY_PROJECT_NAME,
  EMPTY_SCRIVX_XML,
  hydrateBundleFromScrivenerFiles,
  INITIAL_MOCK_BINDER,
  INITIAL_MOCK_RAW_FILES,
  INITIAL_MOCK_SCRIVX_XML,
  MOCK_PROJECT_NAME,
  RawScrivenerDocFiles,
} from '../data/mockScrivenerProject';
import {
  clearAllOfflineCachesFromDb,
  clearCachedProject,
  flushProjectAndQueueImmediate,
  loadCachedProject,
  loadDirtySyncQueueFromDb,
  loadSavedSettings,
  saveCachedProject,
  saveSettingsToDb,
  syncQueueRecordsToDb,
} from '../lib/db';
import {
  addBinderItemInScrivx,
  decodeRtf,
  decodeRtfToPlainText,
  deleteBinderItemInScrivx,
  emptyTrashInScrivx,
  encodePlainTextToRtf,
  formatScrivenerTimestamp,
  moveBinderItemInScrivx,
  moveBinderItemToFolderInScrivx,
  normalizeInlineFormatSpans,
  parseScrivx,
  renameBinderItemInScrivx,
  reorderBinderItemInScrivx,
  stripScrivenerInlineTags,
  touchBinderItemModifiedInScrivx,
} from '../lib/scrivener';
import {
  clearGoogleAuthSession,
  completeGoogleOAuthCallbackUrl,
  demoDriveFetch,
  ensureValidAccessToken,
  fetchDriveAccountEmail,
  formatMobileCopyTitle,
  GOOGLE_DRIVE_SCOPE,
  GoogleAuthSession,
  GoogleDriveApiClient,
  isGoogleOAuthCallbackUrl,
  launchOneClickGoogleOAuthPkce,
  loadGoogleAuthSession,
  loadSavedGoogleClientId,
  openScrivProjectFromDrive,
  resetDemoDriveCloud,
  revokeGoogleAuthToken,
  saveGoogleAuthSession,
  saveGoogleClientId,
  scheduleSilentTokenRefresh,
  signInWithGoogleIdentityServices,
  simulateRemotePcEditOnDemoDrive,
  syncDirtyItemsToDrive,
} from '../lib/drive';
import {
  clearDropboxAuthSession,
  completeDropboxOAuthCallbackUrl,
  DropboxApiClient,
  ensureValidDropboxAccessToken,
  isDropboxOAuthCallbackUrl,
  launchOneClickDropboxOAuthPkce,
  loadDropboxAuthSession,
  loadSavedDropboxAppKey,
  normalizeDropboxItemPath,
  openScrivProjectFromDropbox,
  revokeDropboxAuthToken,
  saveDropboxAppKey,
  scheduleDropboxSilentTokenRefresh,
  syncDirtyItemsToDropbox,
} from '../lib/dropbox';
import { hydrateCredentialVault } from '../lib/security/credentialVault';
import {
  classifyAndroidSafUriOrigin,
  DisallowedNonLocalUriError,
  DropboxStorageProvider,
  GoogleDriveStorageProvider,
  loadRecentLocalProjects,
  LocalFileSystemStorageProvider,
  openLocalScrivProjectBundle,
  purgeDisallowedPersistedSafRoots,
  recordRecentLocalProject,
  removeRecentLocalProject,
  StorageProvider,
} from '../lib/storage';
import {
  collectAllTextSheetsWithFolders,
  findFirstTextSheet,
  findItemByUuid,
  findParentOfItem,
  getAncestorIds,
  isInsideTrash,
  isSystemRootFolder,
  touchItemModified,
} from '../utils/treeUtils';

export function createDefaultSettings(): EditorSettings {
  return {
    counterMode: 'chars',
    autoSaveEnabled: true,
    autoSaveIntervalSec: DEFAULT_AUTO_SAVE_INTERVAL_SEC,
    language: detectDeviceLocale(),
  };
}

export const DEFAULT_SETTINGS: EditorSettings = createDefaultSettings();

function normalizeEditorSettings(
  partial?: Partial<EditorSettings>,
  base?: EditorSettings
): EditorSettings {
  const effectiveBase = base ?? createDefaultSettings();
  if (!partial) return { ...effectiveBase };
  const counterMode =
    partial.counterMode === 'chars' ||
    partial.counterMode === 'charsNoSpace' ||
    partial.counterMode === 'words'
      ? partial.counterMode
      : effectiveBase.counterMode;
  const autoSaveEnabled =
    typeof partial.autoSaveEnabled === 'boolean'
      ? partial.autoSaveEnabled
      : effectiveBase.autoSaveEnabled;
  const autoSaveIntervalSec =
    partial.autoSaveIntervalSec !== undefined
      ? normalizeAutoSaveIntervalSec(partial.autoSaveIntervalSec)
      : effectiveBase.autoSaveIntervalSec;
  const rawLanguage = (partial as { language?: unknown }).language;
  const language: LanguagePreference =
    rawLanguage === 'ko' || rawLanguage === 'en'
      ? rawLanguage
      : rawLanguage !== undefined
        ? detectDeviceLocale()
        : normalizeLanguagePreference(effectiveBase.language);
  return {
    counterMode,
    autoSaveEnabled,
    autoSaveIntervalSec,
    language,
  };
}

const DEFAULT_DRAFT_ID = EMPTY_BINDER[0].uuid;
const INITIAL_DRAFT_ID = INITIAL_MOCK_BINDER[0].uuid;
const INITIAL_SHEET_ID = 'B1000000-0000-4000-8000-000000000101';
export const SYNC_DEBOUNCE_MS = DEFAULT_AUTO_SAVE_INTERVAL_SEC * 1000;

let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let customDriveClientOverride: GoogleDriveApiClient | null = null;
let customDropboxClientOverride: DropboxApiClient | null = null;
let customLocalProviderOverride: LocalFileSystemStorageProvider | null = null;
let defaultLocalProviderInstance: LocalFileSystemStorageProvider | null = null;
let pendingLocalIoChain: Promise<void> = Promise.resolve();
const pendingLocalDeletedUuids = new Set<string>();
let isSyncInFlight = false;

export function setCustomDriveClientForTesting(
  client: GoogleDriveApiClient | null
): void {
  customDriveClientOverride = client;
}

export function setCustomDropboxClientForTesting(
  client: DropboxApiClient | null
): void {
  customDropboxClientOverride = client;
}

export function setCustomLocalStorageProviderForTesting(
  provider: LocalFileSystemStorageProvider | null
): void {
  customLocalProviderOverride = provider;
}

function resolveLocalStorageProvider(): LocalFileSystemStorageProvider {
  if (customLocalProviderOverride) return customLocalProviderOverride;
  if (!defaultLocalProviderInstance) {
    defaultLocalProviderInstance = new LocalFileSystemStorageProvider();
  }
  return defaultLocalProviderInstance;
}

function enqueueLocalDiskIo(task: () => Promise<void>): Promise<void> {
  const next = pendingLocalIoChain.then(task, task);
  pendingLocalIoChain = next.catch(() => {
    // Errors handled inside task so queue never stalls
  });
  return next;
}

function buildDefaultDemoMapping(): {
  mapping: DriveProjectMapping;
  syncItems: Record<string, SyncItemRecord>;
} {
  const baseIso = '2026-10-30T09:00:00.000Z';
  const dataFoldersByUuid: DriveProjectMapping['dataFoldersByUuid'] = {};
  const syncItems: Record<string, SyncItemRecord> = {
    __scrivx__: {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: 'demo-proj-voyage-scrivx',
      serverModifiedTime: baseIso,
      localModifiedTime: null,
      dirty: false,
      requiresBackup: false,
    },
  };

  for (const [uuid, files] of Object.entries(INITIAL_MOCK_RAW_FILES)) {
    const folderId = `demo-voyage-uuid-${uuid}`;
    const entry: DriveProjectMapping['dataFoldersByUuid'][string] = {
      uuid,
      uuidFolderId: folderId,
    };
    if (files.contentRtf) {
      entry.contentFileId = `${folderId}-content`;
      entry.contentModifiedTime = baseIso;
      syncItems[`${uuid}:content`] = {
        key: `${uuid}:content`,
        kind: 'content',
        uuid,
        fileId: entry.contentFileId,
        serverModifiedTime: baseIso,
        localModifiedTime: null,
        dirty: false,
      };
    }
    if (files.synopsisTxt) {
      entry.synopsisFileId = `${folderId}-synopsis`;
      entry.synopsisModifiedTime = baseIso;
      syncItems[`${uuid}:synopsis`] = {
        key: `${uuid}:synopsis`,
        kind: 'synopsis',
        uuid,
        fileId: entry.synopsisFileId,
        serverModifiedTime: baseIso,
        localModifiedTime: null,
        dirty: false,
      };
    }
    if (files.notesRtf) {
      entry.notesFileId = `${folderId}-notes`;
      entry.notesModifiedTime = baseIso;
      syncItems[`${uuid}:notes`] = {
        key: `${uuid}:notes`,
        kind: 'notes',
        uuid,
        fileId: entry.notesFileId,
        serverModifiedTime: baseIso,
        localModifiedTime: null,
        dirty: false,
      };
    }
    dataFoldersByUuid[uuid] = entry;
  }

  return {
    mapping: {
      projectFolderId: 'demo-proj-voyage',
      projectName: MOCK_PROJECT_NAME,
      scrivxFileId: 'demo-proj-voyage-scrivx',
      scrivxFileName: MOCK_PROJECT_NAME.replace(/\.scriv$/i, '.scrivx'),
      scrivxModifiedTime: baseIso,
      filesFolderId: 'demo-proj-voyage-files',
      dataFolderId: 'demo-proj-voyage-data',
      dataFoldersByUuid,
    },
    syncItems,
  };
}

function countDirtyItems(syncItems: Record<string, SyncItemRecord>): number {
  return Object.values(syncItems).filter((i) => i.dirty).length;
}

function markSyncItemDirty(
  syncItems: Record<string, SyncItemRecord>,
  params: {
    key: string;
    kind: SyncItemKind;
    uuid?: string;
    fileId?: string;
    requiresBackup?: boolean;
  }
): Record<string, SyncItemRecord> {
  const existing = syncItems[params.key];
  const nowIso = new Date().toISOString();
  return {
    ...syncItems,
    [params.key]: {
      key: params.key,
      kind: params.kind,
      uuid: params.uuid ?? existing?.uuid,
      fileId: params.fileId ?? existing?.fileId,
      serverModifiedTime: existing?.serverModifiedTime ?? null,
      localModifiedTime: nowIso,
      dirty: true,
      requiresBackup:
        params.requiresBackup !== undefined
          ? Boolean(params.requiresBackup || existing?.requiresBackup)
          : existing?.requiresBackup,
    },
  };
}

function resolveProjectCacheKey(params: {
  storageKind?: StorageBackendKind;
  localProjectRoot?: string | null;
  driveMapping?: DriveProjectMapping | null;
  dropboxMapping?: DropboxProjectMapping | null;
}): string {
  if (params.storageKind === 'local' && params.localProjectRoot) {
    return `local:${params.localProjectRoot}`;
  }
  if (params.storageKind === 'dropbox' && params.dropboxMapping?.projectRoot) {
    return `dropbox:${params.dropboxMapping.projectRoot}`;
  }
  if (params.driveMapping?.projectFolderId) {
    return `project:${params.driveMapping.projectFolderId}`;
  }
  if (params.dropboxMapping?.projectRoot) {
    return `dropbox:${params.dropboxMapping.projectRoot}`;
  }
  return 'active-local-workspace';
}

function resolveScrivxFileRef(state: {
  storageKind: StorageBackendKind;
  driveMapping: DriveProjectMapping | null;
  dropboxMapping: DropboxProjectMapping | null;
}): string | undefined {
  if (state.storageKind === 'dropbox') {
    return state.dropboxMapping?.scrivxPath;
  }
  return state.driveMapping?.scrivxFileId;
}

function resolveDocFileRef(
  state: {
    storageKind: StorageBackendKind;
    driveMapping: DriveProjectMapping | null;
    dropboxMapping: DropboxProjectMapping | null;
  },
  upperUuid: string,
  kind: 'content' | 'synopsis' | 'notes'
): string | undefined {
  if (state.storageKind === 'dropbox') {
    const entry = state.dropboxMapping?.dataFilesByUuid[upperUuid];
    if (!entry) return undefined;
    if (kind === 'content') return entry.contentPath;
    if (kind === 'synopsis') return entry.synopsisPath;
    return entry.notesPath;
  }
  const entry = state.driveMapping?.dataFoldersByUuid[upperUuid];
  if (!entry) return undefined;
  if (kind === 'content') return entry.contentFileId;
  if (kind === 'synopsis') return entry.synopsisFileId;
  return entry.notesFileId;
}

function pickFallbackSecondarySheetId(
  binder: BinderItem[],
  primarySheetId: string | null,
  preferredFolderId?: string | null
): string | null {
  const allSheets = collectAllTextSheetsWithFolders(binder, {
    includeTrash: false,
  });
  if (allSheets.length === 0) return null;

  if (preferredFolderId) {
    const siblingMatch = allSheets.find(
      (entry) =>
        entry.sheet.uuid !== primarySheetId &&
        entry.folderTrail.some((f) => f.uuid === preferredFolderId)
    );
    if (siblingMatch) return siblingMatch.sheet.uuid;
  }

  const otherSheet = allSheets.find(
    (entry) => entry.sheet.uuid !== primarySheetId
  );
  if (otherSheet) return otherSheet.sheet.uuid;

  if (
    primarySheetId &&
    allSheets.some((entry) => entry.sheet.uuid === primarySheetId)
  ) {
    return primarySheetId;
  }

  return allSheets[0].sheet.uuid;
}

interface ScrivStoreState {
  isHydrated: boolean;
  projectName: string;
  storageKind: StorageBackendKind;
  localProjectRoot: string | null;
  recentLocalProjects: RecentLocalProject[];
  isOAuthPending: boolean;
  oauthPendingProvider: 'gdrive' | 'dropbox' | null;
  driveStatus: GoogleDriveAccountStatus;
  dropboxStatus: DropboxAccountStatus;

  // Step 5 Google Drive mapping, Offline Sync Queue, & Conflict Guard states
  driveMapping: DriveProjectMapping | null;
  dropboxMapping: DropboxProjectMapping | null;
  syncItems: Record<string, SyncItemRecord>;
  activeConflict: SyncConflictInfo | null;
  lastBackupScrivxName: string | null;
  isProjectExplorerOpen: boolean;
  availableDriveProjects: DriveScrivFolderSummary[];
  isLoadingDriveProjects: boolean;
  availableDropboxProjects: DropboxScrivFolderSummary[];
  isLoadingDropboxProjects: boolean;
  oauthClientId: string;
  dropboxAppKey: string;

  // Step 2 Scrivener 3 Core Engine representations (.scrivx XML + Files/Data/[UUID]/*.rtf)
  rawScrivxXml: string;
  rawFiles: Record<string, RawScrivenerDocFiles>;

  // Hydrated UI models
  binder: BinderItem[];
  documents: Record<string, DocumentData>;
  expandedFolderIds: string[];
  selectedFolderId: string;
  selectedSheetId: string | null;

  // Navigation & UI states
  activeMobilePane: MobilePane;
  desktopLayout: DesktopLayoutMode;
  isProjectSearchOpen: boolean;
  projectSearchQuery: string;
  isSplitView: boolean;
  splitDirection: SplitDirection;
  secondarySheetId: string | null;
  activeSplitPane: SplitPaneSlot;
  isDistractionFree: boolean;
  isInspectorOpen: boolean;
  isSettingsOpen: boolean;
  settings: EditorSettings;

  // Lifecycle & Persistence
  hydrateFromStorage: () => Promise<void>;
  persistSnapshot: (options?: {
    scheduleSync?: boolean;
    immediateSync?: boolean;
    resetTimer?: boolean;
  }) => void;
  flushToLocalIndexedDbNow: () => Promise<void>;
  resetToMockProject: () => Promise<void>;

  // Step 5 Cloud, Sync Queue, Explorer & Conflict Resolution actions
  getDriveClient: () => GoogleDriveApiClient | null;
  getDropboxClient: () => DropboxApiClient | null;
  getLocalStorageProvider: () => LocalFileSystemStorageProvider;
  getActiveStorageProvider: () => StorageProvider | null;
  flushLocalDiskWrites: () => Promise<void>;
  setProjectExplorerOpen: (open: boolean) => void;
  setNetworkOnline: (online: boolean) => void;
  setOAuthClientId: (clientId: string) => void;
  setDropboxAppKey: (appKey: string) => void;
  startOneClickGoogleLogin: (options?: {
    openExternalUrl?: (url: string) => Promise<void>;
    isNativeRuntime?: boolean;
    isAndroidRuntime?: boolean;
  }) => Promise<{
    authUrl: string;
    state: string;
    redirectUri: string;
  }>;
  startOneClickDropboxLogin: (options?: {
    openExternalUrl?: (url: string) => Promise<void>;
    isNativeRuntime?: boolean;
    appKeyOverride?: string;
  }) => Promise<{
    authUrl: string;
    state: string;
    redirectUri: string;
  }>;
  handleOAuthCallbackUrl: (
    callbackUrl: string,
    fetchImpl?: typeof fetch
  ) => Promise<boolean>;
  pickAndOpenLocalFolder: () => Promise<boolean>;
  openLocalFolderByPath: (projectRoot: string) => Promise<void>;
  removeRecentLocalProjectItem: (path: string) => void;
  connectGoogleOAuth: (clientId: string) => Promise<void>;
  connectWithManualTokens: (params: {
    accessToken: string;
    refreshToken?: string;
    clientId?: string;
    clientSecret?: string;
    expiresInSeconds?: number;
  }) => Promise<void>;
  connectDemoCloudDrive: () => Promise<void>;
  disconnectGoogleDrive: () => void;
  disconnectDropbox: () => void;
  refreshDriveProjectList: () => Promise<DriveScrivFolderSummary[]>;
  refreshDropboxProjectList: () => Promise<DropboxScrivFolderSummary[]>;
  openDriveProject: (folder: { id: string; name: string }) => Promise<void>;
  openDropboxProject: (folder: {
    pathDisplay: string;
    name: string;
  }) => Promise<void>;
  flushSyncQueue: (forceOverwriteKeys?: Set<string>) => Promise<void>;
  syncNow: () => Promise<void>;
  clearOfflineCache: () => Promise<void>;
  resolveSyncConflict: (strategy: ConflictResolutionStrategy) => Promise<void>;
  simulateRemoteConflictForDemo: (target?: 'sheet' | 'scrivx') => string | null;

  // Navigation actions
  selectFolder: (folderUuid: string, switchMobilePane?: boolean) => void;
  selectSheet: (
    sheetUuid: string,
    switchMobilePane?: boolean,
    targetSlot?: SplitPaneSlot
  ) => void;
  toggleFolderExpand: (folderUuid: string) => void;
  setMobilePane: (pane: MobilePane) => void;
  toggleSidebarFromEditor: () => void;
  setDesktopLayout: (mode: DesktopLayoutMode) => void;
  setProjectSearchOpen: (open: boolean) => void;
  setProjectSearchQuery: (query: string) => void;
  toggleSplitView: () => void;
  setSplitView: (enabled: boolean) => void;
  setSplitDirection: (direction: SplitDirection) => void;
  setSecondarySheet: (sheetUuid: string | null) => void;
  setActiveSplitPane: (slot: SplitPaneSlot) => void;
  openInSplitView: (sheetUuid: string) => void;
  setDistractionFree: (active: boolean) => void;
  toggleInspector: () => void;
  setInspectorOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;

  // Binder CRUD actions (backed by .scrivx XML parser/builder)
  addRootFolder: (title?: string) => string;
  addSubfolder: (parentFolderUuid: string, title?: string) => string | null;
  addTextSheet: (parentFolderUuid: string, title?: string) => string | null;
  renameBinderItem: (uuid: string, newTitle: string, allowRaw?: boolean) => void;
  deleteBinderItem: (uuid: string) => void;
  moveBinderItem: (uuid: string, direction: 'up' | 'down') => void;
  reorderBinderItem: (
    draggedUuid: string,
    targetUuid: string,
    position: 'before' | 'after'
  ) => void;
  moveBinderItemToFolder: (
    uuid: string,
    destinationFolderUuid: string | null
  ) => boolean;
  restoreBinderItemFromTrash: (
    uuid: string,
    destinationFolderUuid?: string
  ) => boolean;
  emptyTrash: () => void;

  // Document & Editor actions (backed by Windows Korean RTF codec)
  updateSheetContent: (
    uuid: string,
    content: string,
    contentFormats?: InlineFormatSpan[]
  ) => void;
  updateSheetSynopsis: (uuid: string, synopsis: string) => void;
  updateSheetNotes: (uuid: string, notes: string) => void;

  // Settings & Account Demo actions
  updateSettings: (partial: Partial<EditorSettings>) => void;
  cycleCounterMode: () => void;
  toggleDriveConnectionDemo: () => void;
}

export const useScrivStore = create<ScrivStoreState>((set, get) => ({
  isHydrated: false,
  projectName: EMPTY_PROJECT_NAME,
  storageKind: 'gdrive',
  localProjectRoot: null,
  recentLocalProjects: loadRecentLocalProjects(),
  isOAuthPending: false,
  oauthPendingProvider: null,
  driveStatus: {
    connected: false,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
    mode: 'oauth',
    email: null,
    syncState: 'offline',
    dirtyCount: 0,
    lastSyncedAt: null,
    errorMessage: null,
  },
  dropboxStatus: {
    connected: false,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
    email: null,
    accountId: null,
    syncState: 'offline',
    dirtyCount: 0,
    lastSyncedAt: null,
    errorMessage: null,
  },

  driveMapping: null,
  dropboxMapping: null,
  syncItems: {},
  activeConflict: null,
  lastBackupScrivxName: null,
  isProjectExplorerOpen: false,
  availableDriveProjects: [],
  isLoadingDriveProjects: false,
  availableDropboxProjects: [],
  isLoadingDropboxProjects: false,
  oauthClientId: loadSavedGoogleClientId(),
  dropboxAppKey: loadSavedDropboxAppKey(),

  rawScrivxXml: EMPTY_SCRIVX_XML,
  rawFiles: {},
  binder: EMPTY_BINDER,
  documents: {},
  expandedFolderIds: [EMPTY_BINDER[0].uuid, EMPTY_BINDER[1].uuid],
  selectedFolderId: DEFAULT_DRAFT_ID,
  selectedSheetId: null,

  activeMobilePane: 'library',
  desktopLayout: 'three-pane',
  isProjectSearchOpen: false,
  projectSearchQuery: '',
  isSplitView: false,
  splitDirection: 'vertical',
  secondarySheetId: null,
  activeSplitPane: 'primary',
  isDistractionFree: false,
  isInspectorOpen: false,
  isSettingsOpen: false,
  settings: createDefaultSettings(),

  getDriveClient: () => {
    if (customDriveClientOverride) return customDriveClientOverride;
    const { driveStatus } = get();
    if (!driveStatus.connected) return null;

    if (driveStatus.mode === 'demo') {
      return new GoogleDriveApiClient({
        getAccessToken: async () => 'demo-access-token',
        fetchImpl: demoDriveFetch,
      });
    }

    if (driveStatus.mode === 'oauth') {
      return new GoogleDriveApiClient({
        getAccessToken: () => ensureValidAccessToken(),
      });
    }

    return null;
  },

  getDropboxClient: () => {
    if (customDropboxClientOverride) return customDropboxClientOverride;
    const { dropboxStatus } = get();
    if (!dropboxStatus.connected) return null;
    return new DropboxApiClient({
      getAccessToken: () => ensureValidDropboxAccessToken(),
    });
  },

  getLocalStorageProvider: () => resolveLocalStorageProvider(),

  getActiveStorageProvider: () => {
    const state = get();
    if (state.storageKind === 'local') {
      return resolveLocalStorageProvider();
    }
    if (state.storageKind === 'dropbox') {
      const dbxClient = state.getDropboxClient();
      if (!dbxClient) return null;
      return new DropboxStorageProvider(dbxClient, state.dropboxMapping);
    }
    const client = state.getDriveClient();
    if (!client) return null;
    return new GoogleDriveStorageProvider(client, state.driveMapping);
  },

  flushLocalDiskWrites: async () => {
    if (syncDebounceTimer && get().storageKind === 'local') {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }

    const initial = get();
    if (initial.storageKind === 'local' && initial.localProjectRoot) {
      const hasDirty =
        countDirtyItems(initial.syncItems) > 0 ||
        pendingLocalDeletedUuids.size > 0;
      if (hasDirty) {
        await enqueueLocalDiskIo(async () => {
          const cur = get();
          if (cur.storageKind !== 'local' || !cur.localProjectRoot) return;

          const rootPath = cur.localProjectRoot;
          const provider = resolveLocalStorageProvider();
          const dirtyEntries = Object.values(cur.syncItems).filter(
            (item) => item.dirty
          );
          const toDelete = Array.from(pendingLocalDeletedUuids);
          for (const id of toDelete) {
            pendingLocalDeletedUuids.delete(id);
          }

          const docPayloadsByUuid = new Map<
            string,
            {
              contentRtf?: string;
              synopsisTxt?: string;
              notesRtf?: string;
            }
          >();

          for (const item of dirtyEntries) {
            if (!item.uuid || item.kind === 'scrivx') continue;
            const raw =
              cur.rawFiles[item.uuid] ??
              cur.rawFiles[item.uuid.toUpperCase()] ??
              cur.rawFiles[item.uuid.toLowerCase()];
            if (!raw) continue;
            const existingPayload = docPayloadsByUuid.get(item.uuid) ?? {};
            if (item.kind === 'content') {
              existingPayload.contentRtf = raw.contentRtf;
            } else if (item.kind === 'synopsis') {
              existingPayload.synopsisTxt = raw.synopsisTxt;
            } else if (item.kind === 'notes') {
              existingPayload.notesRtf = raw.notesRtf;
            }
            docPayloadsByUuid.set(item.uuid, existingPayload);
          }

          await Promise.all(
            Array.from(docPayloadsByUuid.entries()).map(([docUuid, payload]) =>
              provider.writeDoc(rootPath, docUuid, payload)
            )
          );

          if (toDelete.length > 0) {
            await Promise.all(
              toDelete.map((id) => provider.deleteDoc(rootPath, id))
            );
          }

          let backupFileName: string | null | undefined;
          const scrivxDirty = dirtyEntries.find((i) => i.kind === 'scrivx');
          if (scrivxDirty) {
            const res = await provider.writeScrivx(rootPath, cur.rawScrivxXml, {
              createBackup: Boolean(scrivxDirty.requiresBackup),
            });
            backupFileName = res.backupFileName;
          }

          const flushedModTimes = new Map(
            dirtyEntries.map((i) => [i.key, i.localModifiedTime])
          );

          set((s) => {
            const nextSyncItems: Record<string, SyncItemRecord> = {
              ...s.syncItems,
            };
            for (const [key, flushedTime] of flushedModTimes.entries()) {
              const currentItem = nextSyncItems[key];
              if (
                currentItem &&
                currentItem.localModifiedTime === flushedTime
              ) {
                nextSyncItems[key] = {
                  ...currentItem,
                  dirty: false,
                  localModifiedTime: null,
                  requiresBackup: false,
                };
              }
            }
            const remainingDirty =
              countDirtyItems(nextSyncItems) + pendingLocalDeletedUuids.size;
            return {
              syncItems: nextSyncItems,
              ...(backupFileName ? { lastBackupScrivxName: backupFileName } : {}),
              driveStatus: {
                ...s.driveStatus,
                dirtyCount: remainingDirty,
                syncState: remainingDirty > 0 ? 'pending' : 'synced',
                lastSyncedAt: new Date().toISOString(),
                errorMessage: null,
              },
            };
          });

          get().persistSnapshot({ scheduleSync: false });
        });
      }
    }

    await pendingLocalIoChain;
  },

  hydrateFromStorage: async () => {
    const [, cachedProject, savedSettings] = await Promise.all([
      hydrateCredentialVault(),
      loadCachedProject(),
      loadSavedSettings(),
    ]);

    const rawSavedAuth = loadGoogleAuthSession();
    if (rawSavedAuth?.mode === 'demo') {
      clearGoogleAuthSession();
    }
    const savedAuth = rawSavedAuth?.mode === 'oauth' ? rawSavedAuth : null;
    const savedDropboxAuth = loadDropboxAuthSession();
    const purgedSafRoots = purgeDisallowedPersistedSafRoots();
    const recents = loadRecentLocalProjects();
    const isOnline =
      typeof navigator !== 'undefined' ? navigator.onLine !== false : true;

    if (savedAuth?.mode === 'oauth' && savedAuth.refreshToken) {
      scheduleSilentTokenRefresh((refreshed) => {
        set((s) => ({
          driveStatus: {
            ...s.driveStatus,
            email: refreshed.email ?? s.driveStatus.email,
          },
        }));
      });
    }

    if (savedDropboxAuth?.refreshToken) {
      scheduleDropboxSilentTokenRefresh((refreshed) => {
        set((s) => ({
          dropboxStatus: {
            ...s.dropboxStatus,
            email: refreshed.email ?? s.dropboxStatus.email,
            accountId: refreshed.accountId ?? s.dropboxStatus.accountId,
          },
        }));
      });
    }

    // Purge any legacy cached dummy/demo project from previous runs
    const isLegacyDemoProject = Boolean(
      cachedProject &&
        (cachedProject.projectName === MOCK_PROJECT_NAME ||
          cachedProject.driveMapping?.projectFolderId?.startsWith('demo-proj-'))
    );
    if (isLegacyDemoProject) {
      await clearCachedProject('project:demo-proj-voyage');
      await clearCachedProject('project:demo-proj-starlight');
    }
    const cachedLocalRoot =
      cachedProject?.storageKind === 'local'
        ? cachedProject.localProjectRoot ?? null
        : null;
    const cachedLocalOrigin = cachedLocalRoot
      ? classifyAndroidSafUriOrigin(cachedLocalRoot)
      : 'non-saf';
    const isDisallowedCachedCloudLocal = Boolean(
      cachedLocalRoot &&
        (purgedSafRoots.includes(cachedLocalRoot) ||
          cachedLocalOrigin === 'google-drive' ||
          cachedLocalOrigin === 'external-cloud')
    );
    if (isDisallowedCachedCloudLocal && cachedLocalRoot) {
      await clearCachedProject(`local:${cachedLocalRoot}`);
    }
    const validCachedProject =
      isLegacyDemoProject || isDisallowedCachedCloudLocal
        ? undefined
        : cachedProject;

    let hydratedState: Partial<ScrivStoreState> = {};

    if (validCachedProject) {
      const projectKey = resolveProjectCacheKey({
        storageKind: validCachedProject.storageKind,
        localProjectRoot: validCachedProject.localProjectRoot,
        driveMapping: validCachedProject.driveMapping,
        dropboxMapping: validCachedProject.dropboxMapping,
      });
      const queuedDirty = await loadDirtySyncQueueFromDb(projectKey);

      const mergedSyncItems: Record<string, SyncItemRecord> = {
        ...(validCachedProject.syncItems ?? {}),
      };
      for (const qItem of queuedDirty) {
        mergedSyncItems[qItem.key] = {
          key: qItem.key,
          kind: qItem.kind,
          uuid: qItem.uuid,
          fileId: qItem.fileId,
          serverModifiedTime: qItem.serverModifiedTime,
          localModifiedTime: qItem.localModifiedTime,
          dirty: true,
          requiresBackup: qItem.requiresBackup,
        };
      }

      if (validCachedProject.rawScrivxXml && validCachedProject.rawFiles) {
        const parsed = hydrateBundleFromScrivenerFiles(
          validCachedProject.rawScrivxXml,
          validCachedProject.rawFiles
        );
        hydratedState = {
          projectName: validCachedProject.projectName,
          storageKind: validCachedProject.storageKind ?? 'gdrive',
          localProjectRoot: validCachedProject.localProjectRoot ?? null,
          rawScrivxXml: validCachedProject.rawScrivxXml,
          rawFiles: validCachedProject.rawFiles,
          binder: parsed.binder,
          documents: parsed.documents,
          driveMapping:
            validCachedProject.storageKind === 'local' ||
            validCachedProject.storageKind === 'dropbox'
              ? null
              : validCachedProject.driveMapping ?? null,
          dropboxMapping:
            validCachedProject.storageKind === 'dropbox'
              ? validCachedProject.dropboxMapping ?? null
              : null,
          syncItems: mergedSyncItems,
          selectedFolderId:
            findItemByUuid(parsed.binder, validCachedProject.selectedFolderId)
              ?.uuid ??
            parsed.binder[0]?.uuid ??
            DEFAULT_DRAFT_ID,
          selectedSheetId:
            validCachedProject.selectedSheetId &&
            findItemByUuid(parsed.binder, validCachedProject.selectedSheetId)
              ? validCachedProject.selectedSheetId
              : null,
          expandedFolderIds: validCachedProject.expandedFolderIds,
        };
      } else {
        const sanitizedDocs = Object.fromEntries(
          Object.entries(validCachedProject.documents ?? {}).map(([id, doc]) => [
            id,
            {
              ...doc,
              content: stripScrivenerInlineTags(doc.content ?? ''),
              notes: stripScrivenerInlineTags(doc.notes ?? ''),
            },
          ])
        );
        hydratedState = {
          projectName: validCachedProject.projectName,
          storageKind: validCachedProject.storageKind ?? 'gdrive',
          localProjectRoot: validCachedProject.localProjectRoot ?? null,
          binder: validCachedProject.binder,
          documents: sanitizedDocs,
          driveMapping:
            validCachedProject.storageKind === 'local' ||
            validCachedProject.storageKind === 'dropbox'
              ? null
              : validCachedProject.driveMapping ?? null,
          dropboxMapping:
            validCachedProject.storageKind === 'dropbox'
              ? validCachedProject.dropboxMapping ?? null
              : null,
          syncItems: mergedSyncItems,
          selectedFolderId:
            findItemByUuid(
              validCachedProject.binder,
              validCachedProject.selectedFolderId
            )?.uuid ??
            validCachedProject.binder[0]?.uuid ??
            DEFAULT_DRAFT_ID,
          selectedSheetId:
            validCachedProject.selectedSheetId &&
            findItemByUuid(
              validCachedProject.binder,
              validCachedProject.selectedSheetId
            )
              ? validCachedProject.selectedSheetId
              : null,
          expandedFolderIds: validCachedProject.expandedFolderIds,
        };
      }
    } else {
      hydratedState = {
        projectName: EMPTY_PROJECT_NAME,
        storageKind: 'gdrive',
        localProjectRoot: null,
        rawScrivxXml: EMPTY_SCRIVX_XML,
        rawFiles: {},
        binder: EMPTY_BINDER,
        documents: {},
        driveMapping: null,
        dropboxMapping: null,
        syncItems: {},
        selectedFolderId: DEFAULT_DRAFT_ID,
        selectedSheetId: null,
        expandedFolderIds: [EMPTY_BINDER[0].uuid, EMPTY_BINDER[1].uuid],
        isProjectExplorerOpen: true,
      };
    }

    const nextSyncItems = hydratedState.syncItems ?? {};
    const effectiveStorageKind = hydratedState.storageKind ?? 'gdrive';
    const dirtyCount = countDirtyItems(nextSyncItems);
    const hydratedSettings = savedSettings
      ? normalizeEditorSettings(savedSettings, createDefaultSettings())
      : createDefaultSettings();

    const isOAuthConnected = Boolean(savedAuth && savedAuth.mode === 'oauth');
    const isDropboxConnected = Boolean(savedDropboxAuth?.accessToken);
    const driveMode: GoogleDriveAccountStatus['mode'] =
      effectiveStorageKind === 'local' ? 'local' : 'oauth';

    set({
      isHydrated: true,
      oauthClientId: loadSavedGoogleClientId(),
      dropboxAppKey: loadSavedDropboxAppKey(),
      recentLocalProjects: recents,
      ...hydratedState,
      driveStatus: {
        ...get().driveStatus,
        connected: isOAuthConnected,
        isOnline,
        mode: driveMode,
        email: isOAuthConnected ? savedAuth?.email ?? null : null,
        dirtyCount: effectiveStorageKind === 'dropbox' ? 0 : dirtyCount,
        syncState:
          effectiveStorageKind === 'local'
            ? dirtyCount > 0
              ? 'pending'
              : 'synced'
            : !isOAuthConnected || !isOnline
              ? 'offline'
              : effectiveStorageKind === 'gdrive' && dirtyCount > 0
                ? 'pending'
                : 'synced',
      },
      dropboxStatus: {
        ...get().dropboxStatus,
        connected: isDropboxConnected,
        isOnline,
        email: isDropboxConnected ? savedDropboxAuth?.email ?? null : null,
        accountId: isDropboxConnected
          ? savedDropboxAuth?.accountId ?? null
          : null,
        dirtyCount: effectiveStorageKind === 'dropbox' ? dirtyCount : 0,
        syncState:
          !isDropboxConnected || !isOnline
            ? 'offline'
            : effectiveStorageKind === 'dropbox' && dirtyCount > 0
              ? 'pending'
              : 'synced',
      },
      settings: hydratedSettings,
    });

    if (isOAuthConnected && isOnline) {
      void get().refreshDriveProjectList();
    }
    if (isDropboxConnected && isOnline) {
      void get().refreshDropboxProjectList();
    }

    if (
      effectiveStorageKind === 'local' &&
      hydratedState.localProjectRoot &&
      dirtyCount > 0 &&
      hydratedSettings.autoSaveEnabled
    ) {
      void get().flushLocalDiskWrites();
    } else if (
      effectiveStorageKind === 'gdrive' &&
      isOAuthConnected &&
      isOnline &&
      dirtyCount > 0 &&
      hydratedSettings.autoSaveEnabled
    ) {
      void get().flushSyncQueue();
    } else if (
      effectiveStorageKind === 'dropbox' &&
      isDropboxConnected &&
      isOnline &&
      dirtyCount > 0 &&
      hydratedSettings.autoSaveEnabled
    ) {
      void get().flushSyncQueue();
    }
  },

  persistSnapshot: (options = {}) => {
    const state = get();
    const hasRealProjectOrContent = Boolean(
      (state.storageKind === 'local' && state.localProjectRoot) ||
        state.driveMapping ||
        state.dropboxMapping ||
        Object.keys(state.documents).length > 0 ||
        state.binder.length > 3
    );

    const projectKey = resolveProjectCacheKey(state);

    if (hasRealProjectOrContent) {
      void saveCachedProject(
        {
          projectName: state.projectName,
          storageKind: state.storageKind,
          localProjectRoot: state.localProjectRoot,
          rawScrivxXml: state.rawScrivxXml,
          rawFiles: state.rawFiles,
          binder: state.binder,
          documents: state.documents,
          selectedFolderId: state.selectedFolderId,
          selectedSheetId: state.selectedSheetId,
          expandedFolderIds: state.expandedFolderIds,
          driveMapping: state.driveMapping,
          dropboxMapping: state.dropboxMapping,
          syncItems: state.syncItems,
        },
        projectKey
      );
    }

    if (state.storageKind === 'local') {
      if (hasRealProjectOrContent) {
        void syncQueueRecordsToDb(projectKey, state.syncItems);
      }
      if (!state.localProjectRoot) {
        return;
      }
      const localDirtyCount =
        countDirtyItems(state.syncItems) + pendingLocalDeletedUuids.size;
      if (localDirtyCount === 0) {
        if (syncDebounceTimer) {
          clearTimeout(syncDebounceTimer);
          syncDebounceTimer = null;
        }
        set((s) => ({
          driveStatus: {
            ...s.driveStatus,
            dirtyCount: 0,
            syncState: 'synced',
          },
        }));
        return;
      }

      if (options.immediateSync) {
        if (syncDebounceTimer) {
          clearTimeout(syncDebounceTimer);
          syncDebounceTimer = null;
        }
        void get().flushLocalDiskWrites();
        return;
      }

      set((s) => ({
        driveStatus: {
          ...s.driveStatus,
          dirtyCount: localDirtyCount,
          syncState: 'pending',
        },
      }));

      if (!state.settings.autoSaveEnabled) {
        if (syncDebounceTimer) {
          clearTimeout(syncDebounceTimer);
          syncDebounceTimer = null;
        }
        return;
      }

      if (options.scheduleSync !== false) {
        if (options.resetTimer && syncDebounceTimer) {
          clearTimeout(syncDebounceTimer);
          syncDebounceTimer = null;
        }
        if (!syncDebounceTimer) {
          const intervalMs = state.settings.autoSaveIntervalSec * 1000;
          syncDebounceTimer = setTimeout(() => {
            syncDebounceTimer = null;
            if (get().settings.autoSaveEnabled) {
              void get().flushLocalDiskWrites();
            }
          }, intervalMs);
        }
      }
      return;
    }

    if (hasRealProjectOrContent) {
      void syncQueueRecordsToDb(projectKey, state.syncItems);
    }

    const dirtyCount = countDirtyItems(state.syncItems);

    if (state.storageKind === 'dropbox') {
      const canSyncDropbox =
        state.dropboxStatus.connected &&
        state.dropboxStatus.isOnline &&
        Boolean(state.dropboxMapping);

      if (state.activeConflict) {
        set((s) => ({
          dropboxStatus: {
            ...s.dropboxStatus,
            dirtyCount,
            syncState: 'conflict',
          },
        }));
        return;
      }

      if (!canSyncDropbox) {
        if (syncDebounceTimer) {
          clearTimeout(syncDebounceTimer);
          syncDebounceTimer = null;
        }
        set((s) => ({
          dropboxStatus: {
            ...s.dropboxStatus,
            dirtyCount,
            syncState: 'offline',
          },
        }));
        return;
      }

      if (dirtyCount === 0) {
        if (syncDebounceTimer) {
          clearTimeout(syncDebounceTimer);
          syncDebounceTimer = null;
        }
        set((s) => ({
          dropboxStatus: {
            ...s.dropboxStatus,
            dirtyCount: 0,
            syncState: 'synced',
          },
        }));
        return;
      }

      if (options.immediateSync) {
        if (syncDebounceTimer) {
          clearTimeout(syncDebounceTimer);
          syncDebounceTimer = null;
        }
        void get().flushSyncQueue();
        return;
      }

      set((s) => ({
        dropboxStatus: {
          ...s.dropboxStatus,
          dirtyCount,
          syncState: isSyncInFlight ? 'syncing' : 'pending',
        },
      }));

      if (!state.settings.autoSaveEnabled) {
        if (syncDebounceTimer) {
          clearTimeout(syncDebounceTimer);
          syncDebounceTimer = null;
        }
        return;
      }

      if (options.scheduleSync !== false) {
        if (options.resetTimer && syncDebounceTimer) {
          clearTimeout(syncDebounceTimer);
          syncDebounceTimer = null;
        }
        if (!syncDebounceTimer) {
          const intervalMs = state.settings.autoSaveIntervalSec * 1000;
          syncDebounceTimer = setTimeout(() => {
            syncDebounceTimer = null;
            if (get().settings.autoSaveEnabled) {
              void get().flushSyncQueue();
            }
          }, intervalMs);
        }
      }
      return;
    }

    const canSyncOnline =
      state.driveStatus.connected &&
      state.driveStatus.isOnline &&
      Boolean(state.driveMapping);

    if (state.activeConflict) {
      set((s) => ({
        driveStatus: {
          ...s.driveStatus,
          dirtyCount,
          syncState: 'conflict',
        },
      }));
      return;
    }

    if (!canSyncOnline) {
      if (syncDebounceTimer) {
        clearTimeout(syncDebounceTimer);
        syncDebounceTimer = null;
      }
      set((s) => ({
        driveStatus: {
          ...s.driveStatus,
          dirtyCount,
          syncState: 'offline',
        },
      }));
      return;
    }

    if (dirtyCount === 0) {
      if (syncDebounceTimer) {
        clearTimeout(syncDebounceTimer);
        syncDebounceTimer = null;
      }
      set((s) => ({
        driveStatus: {
          ...s.driveStatus,
          dirtyCount: 0,
          syncState: 'synced',
        },
      }));
      return;
    }

    if (options.immediateSync) {
      if (syncDebounceTimer) {
        clearTimeout(syncDebounceTimer);
        syncDebounceTimer = null;
      }
      void get().flushSyncQueue();
      return;
    }

    set((s) => ({
      driveStatus: {
        ...s.driveStatus,
        dirtyCount,
        syncState: isSyncInFlight ? 'syncing' : 'pending',
      },
    }));

    if (!state.settings.autoSaveEnabled) {
      if (syncDebounceTimer) {
        clearTimeout(syncDebounceTimer);
        syncDebounceTimer = null;
      }
      return;
    }

    if (options.scheduleSync !== false) {
      if (options.resetTimer && syncDebounceTimer) {
        clearTimeout(syncDebounceTimer);
        syncDebounceTimer = null;
      }
      if (!syncDebounceTimer) {
        const intervalMs = state.settings.autoSaveIntervalSec * 1000;
        syncDebounceTimer = setTimeout(() => {
          syncDebounceTimer = null;
          if (get().settings.autoSaveEnabled) {
            void get().flushSyncQueue();
          }
        }, intervalMs);
      }
    }
  },

  flushToLocalIndexedDbNow: async () => {
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }
    if (
      get().storageKind === 'local' &&
      get().localProjectRoot &&
      get().settings.autoSaveEnabled
    ) {
      await get().flushLocalDiskWrites();
    }
    await pendingLocalIoChain;
    const state = get();
    const hasRealProjectOrContent = Boolean(
      (state.storageKind === 'local' && state.localProjectRoot) ||
        state.driveMapping ||
        state.dropboxMapping ||
        Object.keys(state.documents).length > 0 ||
        state.binder.length > 3
    );
    if (!hasRealProjectOrContent) return;

    const projectKey = resolveProjectCacheKey(state);

    await flushProjectAndQueueImmediate(
      {
        projectName: state.projectName,
        storageKind: state.storageKind,
        localProjectRoot: state.localProjectRoot,
        rawScrivxXml: state.rawScrivxXml,
        rawFiles: state.rawFiles,
        binder: state.binder,
        documents: state.documents,
        selectedFolderId: state.selectedFolderId,
        selectedSheetId: state.selectedSheetId,
        expandedFolderIds: state.expandedFolderIds,
        driveMapping: state.driveMapping,
        dropboxMapping: state.dropboxMapping,
        syncItems: state.syncItems,
      },
      projectKey,
      state.syncItems
    );
  },

  resetToMockProject: async () => {
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }
    pendingLocalDeletedUuids.clear();
    resetDemoDriveCloud();
    await clearCachedProject('project:demo-proj-voyage');
    const freshHydrated = hydrateBundleFromScrivenerFiles(
      INITIAL_MOCK_SCRIVX_XML,
      INITIAL_MOCK_RAW_FILES
    );
    const freshDemo = buildDefaultDemoMapping();
    await syncQueueRecordsToDb('project:demo-proj-voyage', freshDemo.syncItems);

    set({
      projectName: MOCK_PROJECT_NAME,
      storageKind: 'gdrive',
      localProjectRoot: null,
      recentLocalProjects: loadRecentLocalProjects(),
      isOAuthPending: false,
      oauthPendingProvider: null,
      driveMapping: freshDemo.mapping,
      dropboxMapping: null,
      syncItems: freshDemo.syncItems,
      activeConflict: null,
      lastBackupScrivxName: null,
      oauthClientId: loadSavedGoogleClientId(),
      dropboxAppKey: loadSavedDropboxAppKey(),
      rawScrivxXml: INITIAL_MOCK_SCRIVX_XML,
      rawFiles: INITIAL_MOCK_RAW_FILES,
      binder: freshHydrated.binder,
      documents: freshHydrated.documents,
      expandedFolderIds: [
        freshHydrated.binder[0].uuid,
        freshHydrated.binder[1].uuid,
      ],
      selectedFolderId: INITIAL_DRAFT_ID,
      selectedSheetId: INITIAL_SHEET_ID,
      isSplitView: false,
      secondarySheetId: null,
      activeSplitPane: 'primary',
      isProjectSearchOpen: false,
      projectSearchQuery: '',
      isDistractionFree: false,
      driveStatus: {
        connected: true,
        isOnline:
          typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
        mode: 'demo',
        email: 'writer.ulysses@gmail.com',
        syncState: 'synced',
        dirtyCount: 0,
        lastSyncedAt: new Date().toISOString(),
        errorMessage: null,
      },
    });
  },

  setProjectExplorerOpen: (open) => {
    set({ isProjectExplorerOpen: open });
    if (open && get().driveStatus.connected && get().driveStatus.isOnline) {
      void get().refreshDriveProjectList();
    }
    if (open && get().dropboxStatus.connected && get().dropboxStatus.isOnline) {
      void get().refreshDropboxProjectList();
    }
  },

  setNetworkOnline: (online) => {
    set((state) => {
      const dirtyCount = countDirtyItems(state.syncItems);
      return {
        driveStatus: {
          ...state.driveStatus,
          isOnline: online,
          syncState:
            state.storageKind === 'gdrive' && state.activeConflict
              ? 'conflict'
              : !online || !state.driveStatus.connected
                ? 'offline'
                : state.storageKind === 'gdrive' && dirtyCount > 0
                  ? 'pending'
                  : 'synced',
        },
        dropboxStatus: {
          ...state.dropboxStatus,
          isOnline: online,
          syncState:
            state.storageKind === 'dropbox' && state.activeConflict
            ? 'conflict'
            : !online || !state.dropboxStatus.connected
              ? 'offline'
              : state.storageKind === 'dropbox' && dirtyCount > 0
                ? 'pending'
                : 'synced',
        },
      };
    });

    const cur = get();
    const isCloudConnected =
      cur.storageKind === 'dropbox'
        ? cur.dropboxStatus.connected
        : cur.storageKind === 'gdrive'
          ? cur.driveStatus.connected
          : false;

    if (
      online &&
      isCloudConnected &&
      !cur.activeConflict &&
      countDirtyItems(cur.syncItems) > 0 &&
      cur.settings.autoSaveEnabled
    ) {
      void get().flushSyncQueue();
    }
  },

  setOAuthClientId: (clientId) => {
    saveGoogleClientId(clientId);
    set({ oauthClientId: clientId.trim() });
  },

  setDropboxAppKey: (appKey) => {
    saveDropboxAppKey(appKey);
    set({ dropboxAppKey: appKey.trim() });
  },

  startOneClickGoogleLogin: async (options) => {
    set({ isOAuthPending: true, oauthPendingProvider: 'gdrive' });
    try {
      const launched = await launchOneClickGoogleOAuthPkce(options);
      return {
        authUrl: launched.authUrl,
        state: launched.state,
        redirectUri: launched.redirectUri,
      };
    } catch (err) {
      set({ isOAuthPending: false, oauthPendingProvider: null });
      throw err;
    }
  },

  startOneClickDropboxLogin: async (options) => {
    set({ isOAuthPending: true, oauthPendingProvider: 'dropbox' });
    try {
      const launched = await launchOneClickDropboxOAuthPkce(options);
      return {
        authUrl: launched.authUrl,
        state: launched.state,
        redirectUri: launched.redirectUri,
      };
    } catch (err) {
      set({ isOAuthPending: false, oauthPendingProvider: null });
      throw err;
    }
  },

  handleOAuthCallbackUrl: async (callbackUrl, fetchImpl) => {
    const hasGoogleState = isGoogleOAuthCallbackUrl(callbackUrl);
    const isDropboxCallback =
      isDropboxOAuthCallbackUrl(callbackUrl) ||
      (!hasGoogleState && get().oauthPendingProvider === 'dropbox');

    if (isDropboxCallback) {
      try {
        const session = await completeDropboxOAuthCallbackUrl(
          callbackUrl,
          fetchImpl,
          (refreshed) => {
            set((s) => ({
              dropboxStatus: {
                ...s.dropboxStatus,
                email: refreshed.email ?? s.dropboxStatus.email,
                accountId: refreshed.accountId ?? s.dropboxStatus.accountId,
              },
            }));
          }
        );
        if (!session) {
          set({ isOAuthPending: false, oauthPendingProvider: null });
          return false;
        }

        set((state) => ({
          isOAuthPending: false,
          oauthPendingProvider: null,
          storageKind: 'dropbox',
          localProjectRoot: null,
          isProjectExplorerOpen: true,
          dropboxStatus: {
            ...state.dropboxStatus,
            connected: true,
            email: session.email ?? 'Dropbox 계정 연결됨',
            accountId: session.accountId ?? null,
            syncState: state.dropboxStatus.isOnline ? 'synced' : 'offline',
            errorMessage: null,
          },
        }));

        await get().refreshDropboxProjectList();
        return true;
      } catch (err) {
        set((state) => ({
          isOAuthPending: false,
          oauthPendingProvider: null,
          dropboxStatus: {
            ...state.dropboxStatus,
            errorMessage:
              err instanceof Error
                ? err.message
                : 'Dropbox OAuth 로그인 처리 중 오류가 발생했습니다.',
          },
        }));
        throw err;
      }
    }

    try {
      const session = await completeGoogleOAuthCallbackUrl(
        callbackUrl,
        fetchImpl,
        (refreshed) => {
          set((s) => ({
            driveStatus: {
              ...s.driveStatus,
              email: refreshed.email ?? s.driveStatus.email,
            },
          }));
        }
      );
      if (!session) {
        set({ isOAuthPending: false, oauthPendingProvider: null });
        return false;
      }

      set((state) => ({
        isOAuthPending: false,
        oauthPendingProvider: null,
        storageKind: 'gdrive',
        localProjectRoot: null,
        isProjectExplorerOpen: true,
        driveStatus: {
          ...state.driveStatus,
          connected: true,
          mode: 'oauth',
          email: session.email ?? 'Google 계정 연결됨',
          syncState: state.driveStatus.isOnline ? 'synced' : 'offline',
          errorMessage: null,
        },
      }));

      await get().refreshDriveProjectList();
      return true;
    } catch (err) {
      set((state) => ({
        isOAuthPending: false,
        oauthPendingProvider: null,
        driveStatus: {
          ...state.driveStatus,
          errorMessage:
            err instanceof Error
              ? err.message
              : 'Google OAuth 로그인 처리 중 오류가 발생했습니다.',
        },
      }));
      throw err;
    }
  },

  pickAndOpenLocalFolder: async () => {
    const provider = resolveLocalStorageProvider();
    const picked = await provider.pickAndValidateProjectFolder();
    if (!picked) {
      return false;
    }
    await get().openLocalFolderByPath(picked.projectRoot);
    return true;
  },

  openLocalFolderByPath: async (projectRoot) => {
    const state = get();
    if (
      ((state.storageKind === 'gdrive' &&
        state.driveStatus.connected &&
        state.driveStatus.isOnline) ||
        (state.storageKind === 'dropbox' &&
          state.dropboxStatus.connected &&
          state.dropboxStatus.isOnline)) &&
      !state.activeConflict &&
      countDirtyItems(state.syncItems) > 0
    ) {
      await get().flushSyncQueue();
    } else if (
      state.storageKind === 'local' &&
      state.localProjectRoot &&
      (countDirtyItems(state.syncItems) > 0 || pendingLocalDeletedUuids.size > 0)
    ) {
      await get().flushLocalDiskWrites();
    }

    await pendingLocalIoChain;
    pendingLocalDeletedUuids.clear();
    const provider = resolveLocalStorageProvider();
    let loaded: Awaited<ReturnType<typeof openLocalScrivProjectBundle>>;
    try {
      loaded = await openLocalScrivProjectBundle(provider, projectRoot);
    } catch (err) {
      if (err instanceof DisallowedNonLocalUriError) {
        set({ recentLocalProjects: loadRecentLocalProjects() });
      }
      throw err;
    }
    const updatedRecents = recordRecentLocalProject({
      path: loaded.projectRoot,
      name: loaded.projectName,
      scrivxFileName: loaded.scrivxFileName,
    });

    const firstRoot = loaded.binder[0];
    const firstSheet = firstRoot ? findFirstTextSheet(firstRoot) : null;

    set((s) => ({
      projectName: loaded.projectName,
      storageKind: 'local',
      localProjectRoot: loaded.projectRoot,
      recentLocalProjects: updatedRecents,
      driveMapping: null,
      dropboxMapping: null,
      syncItems: {},
      activeConflict: null,
      lastBackupScrivxName: null,
      rawScrivxXml: loaded.rawScrivxXml,
      rawFiles: loaded.rawFiles,
      binder: loaded.binder,
      documents: loaded.documents,
      selectedFolderId: firstRoot?.uuid ?? '',
      selectedSheetId: firstSheet?.uuid ?? null,
      expandedFolderIds: loaded.binder.slice(0, 2).map((b) => b.uuid),
      isSplitView: false,
      secondarySheetId: null,
      activeSplitPane: 'primary',
      isProjectSearchOpen: false,
      projectSearchQuery: '',
      isDistractionFree: false,
      isProjectExplorerOpen: false,
      driveStatus: {
        ...s.driveStatus,
        mode: 'local',
        syncState: 'synced',
        dirtyCount: 0,
        lastSyncedAt: new Date().toISOString(),
        errorMessage: null,
      },
    }));

    get().persistSnapshot({ scheduleSync: false });
  },

  removeRecentLocalProjectItem: (path) => {
    const next = removeRecentLocalProject(path);
    set({ recentLocalProjects: next });
  },

  connectGoogleOAuth: async (clientId) => {
    const effectiveClientId = clientId.trim() || get().oauthClientId;
    if (effectiveClientId) {
      saveGoogleClientId(effectiveClientId);
      set({ oauthClientId: effectiveClientId });
    }
    const session = await signInWithGoogleIdentityServices(effectiveClientId);
    set((state) => ({
      driveStatus: {
        ...state.driveStatus,
        connected: true,
        mode: 'oauth',
        email: session.email ?? 'Google Drive 계정',
        syncState: state.driveStatus.isOnline ? 'synced' : 'offline',
        errorMessage: null,
      },
    }));
    await get().refreshDriveProjectList();
  },

  connectWithManualTokens: async (params) => {
    const trimmedAccess = params.accessToken.trim();
    if (!trimmedAccess) {
      throw new Error('액세스 토큰을 입력해 주세요.');
    }
    const email = await fetchDriveAccountEmail(trimmedAccess);
    const session: GoogleAuthSession = {
      mode: 'oauth',
      accessToken: trimmedAccess,
      refreshToken: params.refreshToken?.trim() || null,
      expiresAt: Date.now() + (params.expiresInSeconds ?? 3600) * 1000,
      scope: GOOGLE_DRIVE_SCOPE,
      email,
      clientId: params.clientId?.trim() || undefined,
      clientSecret: params.clientSecret?.trim() || undefined,
    };
    saveGoogleAuthSession(session);
    set((state) => ({
      driveStatus: {
        ...state.driveStatus,
        connected: true,
        mode: 'oauth',
        email: email ?? 'Google Drive OAuth 연결됨',
        syncState: state.driveStatus.isOnline ? 'synced' : 'offline',
        errorMessage: null,
      },
    }));
    await get().refreshDriveProjectList();
  },

  connectDemoCloudDrive: async () => {
    const demoSession: GoogleAuthSession = {
      mode: 'demo',
      accessToken: 'demo-access-token',
      refreshToken: 'demo-refresh-token',
      expiresAt: Date.now() + 86400 * 1000,
      scope: GOOGLE_DRIVE_SCOPE,
      email: 'writer.ulysses@gmail.com',
    };
    saveGoogleAuthSession(demoSession);
    set((state) => ({
      driveStatus: {
        ...state.driveStatus,
        connected: true,
        mode: 'demo',
        email: 'writer.ulysses@gmail.com',
        syncState: state.driveStatus.isOnline ? 'synced' : 'offline',
        errorMessage: null,
      },
    }));
    const list = await get().refreshDriveProjectList();
    if (list.length > 0 && !get().driveMapping) {
      await get().openDriveProject(list[0]);
    }
  },

  disconnectGoogleDrive: () => {
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }
    const prevSession = loadGoogleAuthSession();
    clearGoogleAuthSession();
    if (prevSession?.mode === 'oauth') {
      void revokeGoogleAuthToken(prevSession);
    }
    set((state) => ({
      availableDriveProjects: [],
      driveStatus: {
        ...state.driveStatus,
        connected: false,
        mode: state.storageKind === 'local' ? 'local' : 'oauth',
        email: null,
        syncState: 'offline',
        errorMessage: null,
      },
    }));
  },

  disconnectDropbox: () => {
    if (syncDebounceTimer && get().storageKind === 'dropbox') {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }
    const prevSession = loadDropboxAuthSession();
    clearDropboxAuthSession();
    if (prevSession) {
      void revokeDropboxAuthToken(prevSession);
    }
    set((state) => ({
      availableDropboxProjects: [],
      dropboxStatus: {
        ...state.dropboxStatus,
        connected: false,
        email: null,
        accountId: null,
        syncState: 'offline',
        errorMessage: null,
      },
    }));
  },

  refreshDriveProjectList: async () => {
    const client = get().getDriveClient();
    if (!client) return [];

    set({ isLoadingDriveProjects: true });
    try {
      const projects = await client.listScrivProjects();
      set({
        availableDriveProjects: projects,
        isLoadingDriveProjects: false,
      });
      return projects;
    } catch (err) {
      set((s) => ({
        isLoadingDriveProjects: false,
        driveStatus: {
          ...s.driveStatus,
          errorMessage:
            err instanceof Error
              ? err.message
              : '.scriv 목록을 불러오지 못했습니다.',
        },
      }));
      return [];
    }
  },

  refreshDropboxProjectList: async () => {
    const client = get().getDropboxClient();
    if (!client) return [];

    set({ isLoadingDropboxProjects: true });
    try {
      const projects = await client.listScrivProjects();
      set({
        availableDropboxProjects: projects,
        isLoadingDropboxProjects: false,
      });
      return projects;
    } catch (err) {
      set((s) => ({
        isLoadingDropboxProjects: false,
        dropboxStatus: {
          ...s.dropboxStatus,
          errorMessage:
            err instanceof Error
              ? err.message
              : 'Dropbox .scriv 목록을 불러오지 못했습니다.',
        },
      }));
      return [];
    }
  },

  openDriveProject: async (folder) => {
    const projectKey = `project:${folder.id}`;
    const state = get();

    // Flush current project dirty queue before switching projects if possible
    if (
      state.storageKind === 'local' &&
      state.localProjectRoot &&
      (countDirtyItems(state.syncItems) > 0 || pendingLocalDeletedUuids.size > 0)
    ) {
      await get().flushLocalDiskWrites();
    } else if (
      ((state.storageKind === 'gdrive' &&
        state.driveStatus.connected &&
        state.driveStatus.isOnline) ||
        (state.storageKind === 'dropbox' &&
          state.dropboxStatus.connected &&
          state.dropboxStatus.isOnline)) &&
      !state.activeConflict &&
      countDirtyItems(state.syncItems) > 0
    ) {
      await get().flushSyncQueue();
    }

    const client = get().getDriveClient();
    if (!client || !get().driveStatus.isOnline) {
      // Offline fallback: open from IndexedDB cache if previously cached
      const cached = await loadCachedProject(projectKey);
      if (!cached || !cached.rawScrivxXml || !cached.rawFiles) {
        throw new Error(
          '오프라인 상태이며 로컬 캐시에 저장된 프로젝트 데이터가 없습니다.'
        );
      }
      const parsed = hydrateBundleFromScrivenerFiles(
        cached.rawScrivxXml,
        cached.rawFiles
      );
      set({
        projectName: cached.projectName,
        storageKind: 'gdrive',
        localProjectRoot: null,
        driveMapping: cached.driveMapping ?? null,
        dropboxMapping: null,
        syncItems: cached.syncItems ?? {},
        activeConflict: null,
        rawScrivxXml: cached.rawScrivxXml,
        rawFiles: cached.rawFiles,
        binder: parsed.binder,
        documents: parsed.documents,
        selectedFolderId: parsed.binder[0]?.uuid ?? '',
        selectedSheetId: findFirstTextSheet(parsed.binder[0])?.uuid ?? null,
        expandedFolderIds: parsed.binder.slice(0, 2).map((b) => b.uuid),
        isSplitView: false,
        secondarySheetId: null,
        activeSplitPane: 'primary',
        isProjectSearchOpen: false,
        projectSearchQuery: '',
        isProjectExplorerOpen: false,
      });
      return;
    }

    set((s) => ({
      driveStatus: {
        ...s.driveStatus,
        syncState: 'syncing',
        errorMessage: null,
      },
    }));

    const loaded = await openScrivProjectFromDrive(client, folder);
    const firstRoot = loaded.binder[0];
    const firstSheet = firstRoot ? findFirstTextSheet(firstRoot) : null;

    set((s) => ({
      projectName: loaded.mapping.projectName,
      storageKind: 'gdrive',
      localProjectRoot: null,
      driveMapping: loaded.mapping,
      dropboxMapping: null,
      syncItems: loaded.syncItems,
      activeConflict: null,
      rawScrivxXml: loaded.rawScrivxXml,
      rawFiles: loaded.rawFiles,
      binder: loaded.binder,
      documents: loaded.documents,
      selectedFolderId: firstRoot?.uuid ?? '',
      selectedSheetId: firstSheet?.uuid ?? null,
      expandedFolderIds: loaded.binder.slice(0, 2).map((b) => b.uuid),
      isSplitView: false,
      secondarySheetId: null,
      activeSplitPane: 'primary',
      isProjectSearchOpen: false,
      projectSearchQuery: '',
      isDistractionFree: false,
      isProjectExplorerOpen: false,
      driveStatus: {
        ...s.driveStatus,
        syncState: 'synced',
        dirtyCount: 0,
        lastSyncedAt: new Date().toISOString(),
        errorMessage: null,
      },
    }));

    get().persistSnapshot({ scheduleSync: false });
  },

  openDropboxProject: async (folder) => {
    const normalizedRoot = normalizeDropboxItemPath(folder.pathDisplay);
    const projectKey = `dropbox:${normalizedRoot}`;
    const state = get();

    if (
      state.storageKind === 'local' &&
      state.localProjectRoot &&
      (countDirtyItems(state.syncItems) > 0 || pendingLocalDeletedUuids.size > 0)
    ) {
      await get().flushLocalDiskWrites();
    } else if (
      ((state.storageKind === 'gdrive' &&
        state.driveStatus.connected &&
        state.driveStatus.isOnline) ||
        (state.storageKind === 'dropbox' &&
          state.dropboxStatus.connected &&
          state.dropboxStatus.isOnline)) &&
      !state.activeConflict &&
      countDirtyItems(state.syncItems) > 0
    ) {
      await get().flushSyncQueue();
    }

    const client = get().getDropboxClient();
    if (!client || !get().dropboxStatus.isOnline) {
      const cached = await loadCachedProject(projectKey);
      if (!cached || !cached.rawScrivxXml || !cached.rawFiles) {
        throw new Error(
          '오프라인 상태이며 로컬 캐시에 저장된 프로젝트 데이터가 없습니다.'
        );
      }
      const parsed = hydrateBundleFromScrivenerFiles(
        cached.rawScrivxXml,
        cached.rawFiles
      );
      set({
        projectName: cached.projectName,
        storageKind: 'dropbox',
        localProjectRoot: null,
        driveMapping: null,
        dropboxMapping: cached.dropboxMapping ?? null,
        syncItems: cached.syncItems ?? {},
        activeConflict: null,
        rawScrivxXml: cached.rawScrivxXml,
        rawFiles: cached.rawFiles,
        binder: parsed.binder,
        documents: parsed.documents,
        selectedFolderId: parsed.binder[0]?.uuid ?? '',
        selectedSheetId: findFirstTextSheet(parsed.binder[0])?.uuid ?? null,
        expandedFolderIds: parsed.binder.slice(0, 2).map((b) => b.uuid),
        isSplitView: false,
        secondarySheetId: null,
        activeSplitPane: 'primary',
        isProjectSearchOpen: false,
        projectSearchQuery: '',
        isProjectExplorerOpen: false,
      });
      return;
    }

    set((s) => ({
      dropboxStatus: {
        ...s.dropboxStatus,
        syncState: 'syncing',
        errorMessage: null,
      },
    }));

    const loaded = await openScrivProjectFromDropbox(client, folder);
    const firstRoot = loaded.binder[0];
    const firstSheet = firstRoot ? findFirstTextSheet(firstRoot) : null;

    set((s) => ({
      projectName: loaded.projectName,
      storageKind: 'dropbox',
      localProjectRoot: null,
      driveMapping: null,
      dropboxMapping: loaded.dropboxMapping,
      syncItems: loaded.syncItems,
      activeConflict: null,
      rawScrivxXml: loaded.rawScrivxXml,
      rawFiles: loaded.rawFiles,
      binder: loaded.binder,
      documents: loaded.documents,
      selectedFolderId: firstRoot?.uuid ?? '',
      selectedSheetId: firstSheet?.uuid ?? null,
      expandedFolderIds: loaded.binder.slice(0, 2).map((b) => b.uuid),
      isSplitView: false,
      secondarySheetId: null,
      activeSplitPane: 'primary',
      isProjectSearchOpen: false,
      projectSearchQuery: '',
      isDistractionFree: false,
      isProjectExplorerOpen: false,
      dropboxStatus: {
        ...s.dropboxStatus,
        syncState: 'synced',
        dirtyCount: 0,
        lastSyncedAt: new Date().toISOString(),
        errorMessage: null,
      },
    }));

    get().persistSnapshot({ scheduleSync: false });
  },

  flushSyncQueue: async (forceOverwriteKeys) => {
    if (isSyncInFlight && !forceOverwriteKeys) return;
    const state = get();

    if (state.storageKind === 'dropbox') {
      const dbxClient = state.getDropboxClient();
      if (
        !dbxClient ||
        !state.dropboxMapping ||
        !state.dropboxStatus.connected ||
        !state.dropboxStatus.isOnline
      ) {
        return;
      }

      const dirtyCount = countDirtyItems(state.syncItems);
      if (dirtyCount === 0) return;

      if (syncDebounceTimer) {
        clearTimeout(syncDebounceTimer);
        syncDebounceTimer = null;
      }

      isSyncInFlight = true;
      set((s) => ({
        dropboxStatus: {
          ...s.dropboxStatus,
          syncState: 'syncing',
          errorMessage: null,
        },
      }));

      try {
        const result = await syncDirtyItemsToDropbox({
          client: dbxClient,
          mapping: state.dropboxMapping,
          binder: state.binder,
          rawScrivxXml: state.rawScrivxXml,
          rawFiles: state.rawFiles,
          syncItems: state.syncItems,
          forceOverwriteKeys,
        });

        if (result.status === 'conflict') {
          const remainingDirty = countDirtyItems(result.syncItems);
          set((s) => ({
            dropboxMapping: result.mapping,
            syncItems: result.syncItems,
            activeConflict: result.conflict,
            dropboxStatus: {
              ...s.dropboxStatus,
              dirtyCount: remainingDirty,
              syncState: 'conflict',
            },
          }));
          get().persistSnapshot({ scheduleSync: false });
          return;
        }

        const remainingDirty = countDirtyItems(result.syncItems);
        set((s) => ({
          dropboxMapping: result.mapping,
          syncItems: result.syncItems,
          activeConflict: null,
          ...(result.backedUpScrivxFileName
            ? { lastBackupScrivxName: result.backedUpScrivxFileName }
            : {}),
          dropboxStatus: {
            ...s.dropboxStatus,
            dirtyCount: remainingDirty,
            syncState: remainingDirty > 0 ? 'pending' : 'synced',
            lastSyncedAt: new Date().toISOString(),
            errorMessage: null,
          },
        }));
        get().persistSnapshot({
          scheduleSync: remainingDirty > 0 && get().settings.autoSaveEnabled,
        });
      } catch (err) {
        set((s) => ({
          dropboxStatus: {
            ...s.dropboxStatus,
            syncState: 'error',
            errorMessage:
              err instanceof Error
                ? err.message
                : 'Dropbox 동기화 중 네트워크 오류가 발생했습니다.',
          },
        }));
      } finally {
        isSyncInFlight = false;
      }
      return;
    }

    const client = state.getDriveClient();
    if (
      !client ||
      !state.driveMapping ||
      !state.driveStatus.connected ||
      !state.driveStatus.isOnline
    ) {
      return;
    }

    const dirtyCount = countDirtyItems(state.syncItems);
    if (dirtyCount === 0) return;

    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }

    isSyncInFlight = true;
    set((s) => ({
      driveStatus: {
        ...s.driveStatus,
        syncState: 'syncing',
        errorMessage: null,
      },
    }));

    try {
      const result = await syncDirtyItemsToDrive({
        client,
        mapping: state.driveMapping,
        binder: state.binder,
        rawScrivxXml: state.rawScrivxXml,
        rawFiles: state.rawFiles,
        syncItems: state.syncItems,
        forceOverwriteKeys,
      });

      if (result.status === 'conflict') {
        const remainingDirty = countDirtyItems(result.syncItems);
        set((s) => ({
          driveMapping: result.mapping,
          syncItems: result.syncItems,
          activeConflict: result.conflict,
          driveStatus: {
            ...s.driveStatus,
            dirtyCount: remainingDirty,
            syncState: 'conflict',
          },
        }));
        get().persistSnapshot({ scheduleSync: false });
        return;
      }

      const remainingDirty = countDirtyItems(result.syncItems);
      set((s) => ({
        driveMapping: result.mapping,
        syncItems: result.syncItems,
        activeConflict: null,
        ...(result.backedUpScrivxFileName
          ? { lastBackupScrivxName: result.backedUpScrivxFileName }
          : {}),
        driveStatus: {
          ...s.driveStatus,
          dirtyCount: remainingDirty,
          syncState: remainingDirty > 0 ? 'pending' : 'synced',
          lastSyncedAt: new Date().toISOString(),
          errorMessage: null,
        },
      }));
      get().persistSnapshot({
        scheduleSync: remainingDirty > 0 && get().settings.autoSaveEnabled,
      });
    } catch (err) {
      set((s) => ({
        driveStatus: {
          ...s.driveStatus,
          syncState: 'error',
          errorMessage:
            err instanceof Error
              ? err.message
              : '동기화 중 네트워크 오류가 발생했습니다.',
        },
      }));
    } finally {
      isSyncInFlight = false;
    }
  },

  syncNow: async () => {
    const state = get();

    if (state.storageKind === 'local' && state.localProjectRoot) {
      const hadDirty =
        countDirtyItems(state.syncItems) > 0 ||
        pendingLocalDeletedUuids.size > 0;
      if (hadDirty) {
        await get().flushLocalDiskWrites();
      } else {
        const provider = resolveLocalStorageProvider();
        await enqueueLocalDiskIo(async () => {
          await provider.writeScrivx(
            state.localProjectRoot!,
            get().rawScrivxXml,
            {
              createBackup: false,
            }
          );
        });
      }
      await get().flushToLocalIndexedDbNow();
      set((s) => ({
        driveStatus: {
          ...s.driveStatus,
          syncState: 'synced',
          dirtyCount: 0,
          lastSyncedAt: new Date().toISOString(),
          errorMessage: null,
        },
      }));
      return;
    }

    await state.flushToLocalIndexedDbNow();

    if (state.storageKind === 'dropbox') {
      if (!state.dropboxStatus.connected || !state.dropboxStatus.isOnline) {
        return;
      }
      if (countDirtyItems(state.syncItems) > 0) {
        await get().flushSyncQueue();
        return;
      }
      const dbxClient = state.getDropboxClient();
      if (!dbxClient || !state.dropboxMapping) return;

      set((s) => ({
        dropboxStatus: {
          ...s.dropboxStatus,
          syncState: 'syncing',
          errorMessage: null,
        },
      }));

      try {
        await dbxClient.getMetadata(state.dropboxMapping.scrivxPath);
        set((s) => ({
          dropboxStatus: {
            ...s.dropboxStatus,
            syncState: 'synced',
            lastSyncedAt: new Date().toISOString(),
            errorMessage: null,
          },
        }));
      } catch (err) {
        set((s) => ({
          dropboxStatus: {
            ...s.dropboxStatus,
            syncState: 'error',
            errorMessage:
              err instanceof Error
                ? err.message
                : 'Dropbox 수동 동기화 확인 중 오류가 발생했습니다.',
          },
        }));
      }
      return;
    }

    if (!state.driveStatus.connected || !state.driveStatus.isOnline) {
      return;
    }

    if (countDirtyItems(state.syncItems) > 0) {
      await get().flushSyncQueue();
      return;
    }

    const client = state.getDriveClient();
    if (!client || !state.driveMapping) return;

    set((s) => ({
      driveStatus: {
        ...s.driveStatus,
        syncState: 'syncing',
        errorMessage: null,
      },
    }));

    try {
      await client.getFileMetadata(state.driveMapping.scrivxFileId);
      set((s) => ({
        driveStatus: {
          ...s.driveStatus,
          syncState: 'synced',
          lastSyncedAt: new Date().toISOString(),
          errorMessage: null,
        },
      }));
    } catch (err) {
      set((s) => ({
        driveStatus: {
          ...s.driveStatus,
          syncState: 'error',
          errorMessage:
            err instanceof Error
              ? err.message
              : '수동 동기화 확인 중 오류가 발생했습니다.',
        },
      }));
    }
  },

  clearOfflineCache: async () => {
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }
    pendingLocalDeletedUuids.clear();
    await clearAllOfflineCachesFromDb();
    set((state) => {
      const clearedSyncItems: Record<string, SyncItemRecord> = {};
      for (const [k, item] of Object.entries(state.syncItems)) {
        clearedSyncItems[k] = {
          ...item,
          dirty: false,
          localModifiedTime: null,
          requiresBackup: false,
        };
      }
      return {
        syncItems: clearedSyncItems,
        activeConflict: null,
        driveStatus: {
          ...state.driveStatus,
          dirtyCount: 0,
          syncState:
            state.driveStatus.connected && state.driveStatus.isOnline
              ? 'synced'
              : 'offline',
          errorMessage: null,
        },
        dropboxStatus: {
          ...state.dropboxStatus,
          dirtyCount: 0,
          syncState:
            state.dropboxStatus.connected && state.dropboxStatus.isOnline
              ? 'synced'
              : 'offline',
          errorMessage: null,
        },
      };
    });
  },

  resolveSyncConflict: async (strategy) => {
    const state = get();
    const conflict = state.activeConflict;
    if (!conflict) return;

    const isDropbox =
      conflict.provider === 'dropbox' || state.storageKind === 'dropbox';
    const driveClient = isDropbox ? null : state.getDriveClient();
    const dbxClient = isDropbox ? state.getDropboxClient() : null;

    if (isDropbox && (!dbxClient || !state.dropboxMapping)) return;
    if (!isDropbox && (!driveClient || !state.driveMapping)) return;

    const scrivxFileRef = isDropbox
      ? state.dropboxMapping!.scrivxPath
      : state.driveMapping!.scrivxFileId;

    const fetchRemoteFile = async (
      fileRef: string
    ): Promise<{ id: string; modifiedTime: string; text: string }> => {
      if (isDropbox && dbxClient) {
        const downloaded = await dbxClient.downloadFileWithMetadata(fileRef);
        return {
          id: downloaded.metadata?.path_display ?? fileRef,
          modifiedTime: downloaded.serverModified ?? new Date().toISOString(),
          text: downloaded.content,
        };
      }
      const [meta, text] = await Promise.all([
        driveClient!.getFileMetadata(fileRef),
        driveClient!.downloadFileText(fileRef),
      ]);
      return {
        id: meta.id,
        modifiedTime: meta.modifiedTime,
        text,
      };
    };

    const markSyncingStatus = () => {
      if (isDropbox) {
        set((s) => ({
          dropboxStatus: { ...s.dropboxStatus, syncState: 'syncing' },
        }));
      } else {
        set((s) => ({
          driveStatus: { ...s.driveStatus, syncState: 'syncing' },
        }));
      }
    };

    // Option 2: [내 모바일 버전으로 덮어쓰기]
    if (strategy === 'overwrite-mobile') {
      set({ activeConflict: null });
      await get().flushSyncQueue(new Set([conflict.key]));
      return;
    }

    // Option 3: [클라우드 버전 불러오기]
    if (strategy === 'load-cloud') {
      markSyncingStatus();

      const remoteLoaded = await fetchRemoteFile(conflict.fileId);
      const remoteMeta = {
        id: remoteLoaded.id,
        modifiedTime: remoteLoaded.modifiedTime,
      };
      const remoteText = remoteLoaded.text;

      if (conflict.kind === 'scrivx') {
        const parsedBinder = parseScrivx(remoteText);
        const nextSyncItems: Record<string, SyncItemRecord> = {
          ...state.syncItems,
          __scrivx__: {
            key: '__scrivx__',
            kind: 'scrivx',
            fileId: remoteMeta.id,
            serverModifiedTime: remoteMeta.modifiedTime,
            localModifiedTime: null,
            dirty: false,
            requiresBackup: false,
          },
        };
        set({
          rawScrivxXml: remoteText,
          binder: parsedBinder,
          ...(isDropbox && state.dropboxMapping
            ? {
                dropboxMapping: {
                  ...state.dropboxMapping,
                  scrivxModifiedTime: remoteMeta.modifiedTime,
                },
              }
            : state.driveMapping
              ? {
                  driveMapping: {
                    ...state.driveMapping,
                    scrivxModifiedTime: remoteMeta.modifiedTime,
                  },
                }
              : {}),
          syncItems: nextSyncItems,
          activeConflict: null,
        });
      } else if (conflict.uuid) {
        const uuid = conflict.uuid.toUpperCase();
        const existingDoc = state.documents[uuid] ?? {
          uuid,
          content: '',
          synopsis: '',
          notes: '',
        };
        const existingRaw = state.rawFiles[uuid] ?? {
          contentRtf: '',
          synopsisTxt: '',
          notesRtf: '',
        };

        const nextDoc = { ...existingDoc };
        const nextRaw = { ...existingRaw };
        if (conflict.kind === 'content') {
          const decodedRemote = decodeRtf(remoteText);
          nextRaw.contentRtf = remoteText;
          nextDoc.content = decodedRemote.text;
          nextDoc.contentFormats = decodedRemote.formats;
        } else if (conflict.kind === 'synopsis') {
          nextRaw.synopsisTxt = remoteText;
          nextDoc.synopsis = remoteText;
        } else if (conflict.kind === 'notes') {
          nextRaw.notesRtf = remoteText;
          nextDoc.notes = decodeRtfToPlainText(remoteText);
        }

        const nextSyncItems: Record<string, SyncItemRecord> = {
          ...state.syncItems,
          [conflict.key]: {
            ...state.syncItems[conflict.key],
            key: conflict.key,
            kind: conflict.kind,
            uuid,
            fileId: remoteMeta.id,
            serverModifiedTime: remoteMeta.modifiedTime,
            localModifiedTime: null,
            dirty: false,
          },
        };

        // If __scrivx__ was only touched for Modified timestamp (not structural), clear it too
        const scrivxItem = nextSyncItems.__scrivx__;
        if (scrivxItem && scrivxItem.dirty && !scrivxItem.requiresBackup) {
          nextSyncItems.__scrivx__ = {
            ...scrivxItem,
            dirty: false,
            localModifiedTime: null,
          };
        }

        set({
          rawFiles: { ...state.rawFiles, [uuid]: nextRaw },
          documents: { ...state.documents, [uuid]: nextDoc },
          syncItems: nextSyncItems,
          activeConflict: null,
        });
      }

      get().persistSnapshot({ scheduleSync: false });
      if (countDirtyItems(get().syncItems) > 0) {
        await get().flushSyncQueue();
      } else {
        if (isDropbox) {
          set((s) => ({
            dropboxStatus: {
              ...s.dropboxStatus,
              dirtyCount: 0,
              syncState: 'synced',
              lastSyncedAt: new Date().toISOString(),
            },
          }));
        } else {
          set((s) => ({
            driveStatus: {
              ...s.driveStatus,
              dirtyCount: 0,
              syncState: 'synced',
              lastSyncedAt: new Date().toISOString(),
            },
          }));
        }
      }
      return;
    }

    // Option 1 (Recommended): [안전하게 새 파일로 분리 저장 (권장)]
    markSyncingStatus();

    if (conflict.uuid) {
      const uuid = conflict.uuid.toUpperCase();
      const origBinderItem = findItemByUuid(state.binder, uuid);
      const parentFolder = findParentOfItem(state.binder, uuid);
      const mobileDoc = state.documents[uuid] ?? {
        uuid,
        content: '',
        synopsis: '',
        notes: '',
      };
      const mobileRaw = state.rawFiles[uuid] ?? {
        contentRtf: encodePlainTextToRtf(
          mobileDoc.content,
          mobileDoc.contentFormats
        ),
        synopsisTxt: mobileDoc.synopsis,
        notesRtf: mobileDoc.notes ? encodePlainTextToRtf(mobileDoc.notes) : '',
      };

      // Fetch latest cloud file for original UUID + check latest cloud .scrivx so we don't collide on .scrivx
      const [remoteFileLoaded, remoteScrivxLoaded] = await Promise.all([
        fetchRemoteFile(conflict.fileId),
        fetchRemoteFile(scrivxFileRef),
      ]);
      const remoteFileMeta = {
        id: remoteFileLoaded.id,
        modifiedTime: remoteFileLoaded.modifiedTime,
      };
      const remoteFileText = remoteFileLoaded.text;
      const remoteScrivxMeta = {
        id: remoteScrivxLoaded.id,
        modifiedTime: remoteScrivxLoaded.modifiedTime,
      };
      const remoteScrivxXml = remoteScrivxLoaded.text;

      const restoredOrigDoc = { ...mobileDoc };
      const restoredOrigRaw = { ...mobileRaw };
      if (conflict.kind === 'content') {
        const decodedRemote = decodeRtf(remoteFileText);
        restoredOrigRaw.contentRtf = remoteFileText;
        restoredOrigDoc.content = decodedRemote.text;
        restoredOrigDoc.contentFormats = decodedRemote.formats;
      } else if (conflict.kind === 'synopsis') {
        restoredOrigRaw.synopsisTxt = remoteFileText;
        restoredOrigDoc.synopsis = remoteFileText;
      } else if (conflict.kind === 'notes') {
        restoredOrigRaw.notesRtf = remoteFileText;
        restoredOrigDoc.notes = decodeRtfToPlainText(remoteFileText);
      }

      // Base .scrivx on remote if remote .scrivx was also updated, otherwise local .scrivx
      const baseXml =
        remoteScrivxMeta.modifiedTime !==
        state.syncItems.__scrivx__?.serverModifiedTime
          ? remoteScrivxXml
          : state.rawScrivxXml;

      const copyTitle = formatMobileCopyTitle(
        origBinderItem?.title || '제목 없는 시트'
      );

      const { xmlContent: forkedXml, createdItem } = addBinderItemInScrivx(
        baseXml,
        {
          parentUuid: parentFolder?.uuid ?? state.binder[0]?.uuid ?? null,
          type: 'Text',
          title: copyTitle,
          insertAfterUuid: uuid,
        }
      );

      const forkedUuid = createdItem.uuid;
      const nextBinder = parseScrivx(forkedXml);
      const nowIso = new Date().toISOString();

      let nextSyncItems: Record<string, SyncItemRecord> = {
        ...state.syncItems,
        [conflict.key]: {
          ...state.syncItems[conflict.key],
          key: conflict.key,
          kind: conflict.kind,
          uuid,
          fileId: remoteFileMeta.id,
          serverModifiedTime: remoteFileMeta.modifiedTime,
          localModifiedTime: null,
          dirty: false,
        },
        __scrivx__: {
          key: '__scrivx__',
          kind: 'scrivx',
          fileId: scrivxFileRef,
          serverModifiedTime: remoteScrivxMeta.modifiedTime,
          localModifiedTime: nowIso,
          dirty: true,
          requiresBackup: true,
        },
        [`${forkedUuid}:content`]: {
          key: `${forkedUuid}:content`,
          kind: 'content',
          uuid: forkedUuid,
          serverModifiedTime: null,
          localModifiedTime: nowIso,
          dirty: true,
        },
      };

      if (mobileRaw.synopsisTxt) {
        nextSyncItems = markSyncItemDirty(nextSyncItems, {
          key: `${forkedUuid}:synopsis`,
          kind: 'synopsis',
          uuid: forkedUuid,
        });
      }
      if (mobileRaw.notesRtf) {
        nextSyncItems = markSyncItemDirty(nextSyncItems, {
          key: `${forkedUuid}:notes`,
          kind: 'notes',
          uuid: forkedUuid,
        });
      }

      set({
        rawScrivxXml: forkedXml,
        binder: nextBinder,
        rawFiles: {
          ...state.rawFiles,
          [uuid]: restoredOrigRaw,
          [forkedUuid]: { ...mobileRaw },
        },
        documents: {
          ...state.documents,
          [uuid]: restoredOrigDoc,
          [forkedUuid]: {
            uuid: forkedUuid,
            content: mobileDoc.content,
            contentFormats: mobileDoc.contentFormats,
            synopsis: mobileDoc.synopsis,
            notes: mobileDoc.notes,
          },
        },
        selectedSheetId: forkedUuid,
        syncItems: nextSyncItems,
        activeConflict: null,
      });

      get().persistSnapshot({ scheduleSync: false });
      await get().flushSyncQueue();
      return;
    }

    // If conflict was directly on .scrivx: pull remote .scrivx, fork currently selected/dirty sheet onto it
    const remoteScrivxLoaded = await fetchRemoteFile(conflict.fileId);
    const remoteScrivxMeta = {
      id: remoteScrivxLoaded.id,
      modifiedTime: remoteScrivxLoaded.modifiedTime,
    };
    const remoteScrivxXml = remoteScrivxLoaded.text;
    const remoteBinder = parseScrivx(remoteScrivxXml);
    const activeUuid = state.selectedSheetId;
    let mergedXml = remoteScrivxXml;
    const extraRaw: Record<string, RawScrivenerDocFiles> = {};
    const extraDocs: Record<string, DocumentData> = {};
    let nextSelectedSheetId = state.selectedSheetId;
    const nowIso = new Date().toISOString();

    const nextSyncItems: Record<string, SyncItemRecord> = {
      ...state.syncItems,
      __scrivx__: {
        key: '__scrivx__',
        kind: 'scrivx',
        fileId: remoteScrivxMeta.id,
        serverModifiedTime: remoteScrivxMeta.modifiedTime,
        localModifiedTime: nowIso,
        dirty: true,
        requiresBackup: true,
      },
    };

    if (activeUuid && state.documents[activeUuid]) {
      const localItem = findItemByUuid(state.binder, activeUuid);
      const localParent = findParentOfItem(state.binder, activeUuid);
      const parentExistsInRemote =
        localParent && findItemByUuid(remoteBinder, localParent.uuid);

      const { xmlContent, createdItem } = addBinderItemInScrivx(mergedXml, {
        parentUuid: parentExistsInRemote
          ? localParent.uuid
          : remoteBinder[0]?.uuid ?? null,
        type: 'Text',
        title: formatMobileCopyTitle(localItem?.title || '모바일 작성 문서'),
        insertAfterUuid: activeUuid,
      });
      mergedXml = xmlContent;
      nextSelectedSheetId = createdItem.uuid;
      const localDoc = state.documents[activeUuid];
      extraDocs[createdItem.uuid] = {
        ...localDoc,
        uuid: createdItem.uuid,
      };
      extraRaw[createdItem.uuid] = state.rawFiles[activeUuid] ?? {
        contentRtf: encodePlainTextToRtf(
          localDoc.content,
          localDoc.contentFormats
        ),
        synopsisTxt: localDoc.synopsis,
        notesRtf: localDoc.notes ? encodePlainTextToRtf(localDoc.notes) : '',
      };
      nextSyncItems[`${createdItem.uuid}:content`] = {
        key: `${createdItem.uuid}:content`,
        kind: 'content',
        uuid: createdItem.uuid,
        serverModifiedTime: null,
        localModifiedTime: nowIso,
        dirty: true,
      };
    }

    set({
      rawScrivxXml: mergedXml,
      binder: parseScrivx(mergedXml),
      rawFiles: { ...state.rawFiles, ...extraRaw },
      documents: { ...state.documents, ...extraDocs },
      selectedSheetId: nextSelectedSheetId,
      syncItems: nextSyncItems,
      activeConflict: null,
    });

    get().persistSnapshot({ scheduleSync: false });
    await get().flushSyncQueue();
  },

  simulateRemoteConflictForDemo: (target = 'sheet') => {
    const state = get();
    if (state.driveStatus.mode !== 'demo' || !state.driveMapping) return null;

    if (target === 'scrivx') {
      const remoteXml = renameBinderItemInScrivx(
        state.rawScrivxXml,
        state.binder[0].uuid,
        '원고 (PC에서 수정됨)'
      );
      simulateRemotePcEditOnDemoDrive({
        fileId: state.driveMapping.scrivxFileId,
        newRawContent: remoteXml,
      });
      return state.driveMapping.scrivxFileName;
    }

    const sheetId = state.selectedSheetId;
    if (!sheetId) return null;
    const entry = state.driveMapping.dataFoldersByUuid[sheetId];
    if (!entry?.contentFileId) return null;

    const currentContent = state.documents[sheetId]?.content ?? '';
    const pcUpdatedText =
      currentContent +
      '\n\n[Windows PC에서 방금 추가된 문단: 클라우드 수정 시간 갱신됨]';
    simulateRemotePcEditOnDemoDrive({
      fileId: entry.contentFileId,
      newRawContent: encodePlainTextToRtf(pcUpdatedText),
    });
    const item = findItemByUuid(state.binder, sheetId);
    return item?.title || sheetId;
  },

  selectFolder: (folderUuid, switchMobilePane = true) => {
    const state = get();
    const folder = findItemByUuid(state.binder, folderUuid);
    if (!folder || folder.type === 'Text') return;

    const hadDirty =
      state.selectedFolderId !== folderUuid &&
      countDirtyItems(state.syncItems) > 0;

    const ancestors = getAncestorIds(state.binder, folderUuid) ?? [];
    const nextExpanded = Array.from(
      new Set([...state.expandedFolderIds, ...ancestors, folderUuid])
    );

    let nextSheetId = state.selectedSheetId;
    if (!nextSheetId || !findItemByUuid(state.binder, nextSheetId)) {
      nextSheetId = findFirstTextSheet(folder)?.uuid ?? null;
    }

    set({
      selectedFolderId: folderUuid,
      selectedSheetId: nextSheetId,
      expandedFolderIds: nextExpanded,
      activeMobilePane: switchMobilePane ? 'sheets' : state.activeMobilePane,
      isDistractionFree: false,
    });
    // Flush dirty files immediately when navigating to another folder/sheet
    get().persistSnapshot({
      scheduleSync: false,
      immediateSync: hadDirty && state.settings.autoSaveEnabled,
    });
  },

  selectSheet: (sheetUuid, switchMobilePane = true, targetSlot) => {
    const state = get();
    const item = findItemByUuid(state.binder, sheetUuid);
    if (!item || item.type !== 'Text') return;

    const isMobileViewport =
      typeof window !== 'undefined' && window.innerWidth < 768;
    const effectiveSlot: SplitPaneSlot =
      targetSlot ??
      (!isMobileViewport && state.isSplitView
        ? state.activeSplitPane
        : 'primary');

    if (effectiveSlot === 'secondary' && state.isSplitView) {
      const switchingSecondary =
        state.secondarySheetId !== sheetUuid &&
        countDirtyItems(state.syncItems) > 0;
      set({
        secondarySheetId: sheetUuid,
        activeSplitPane: 'secondary',
        isDistractionFree: false,
      });
      get().persistSnapshot({
        scheduleSync: false,
        immediateSync: switchingSecondary && state.settings.autoSaveEnabled,
      });
      return;
    }

    const switchingDocument =
      state.selectedSheetId !== sheetUuid &&
      countDirtyItems(state.syncItems) > 0;

    set({
      selectedSheetId: sheetUuid,
      activeMobilePane: switchMobilePane ? 'editor' : state.activeMobilePane,
      isDistractionFree: false,
    });
    // Step 5 Section 2.3: Upload dirty files immediately when moving to another document
    get().persistSnapshot({
      scheduleSync: false,
      immediateSync: switchingDocument && state.settings.autoSaveEnabled,
    });
  },

  toggleFolderExpand: (folderUuid) => {
    set((state) => {
      const exists = state.expandedFolderIds.includes(folderUuid);
      const next = exists
        ? state.expandedFolderIds.filter((id) => id !== folderUuid)
        : [...state.expandedFolderIds, folderUuid];
      return { expandedFolderIds: next };
    });
    get().persistSnapshot({ scheduleSync: false });
  },

  setMobilePane: (pane) => {
    set({ activeMobilePane: pane, isDistractionFree: false });
  },

  toggleSidebarFromEditor: () => {
    set((state) => {
      const nextLayout: DesktopLayoutMode =
        state.desktopLayout === 'three-pane'
          ? 'two-pane'
          : state.desktopLayout === 'two-pane'
            ? 'editor-only'
            : 'three-pane';
      return {
        desktopLayout: nextLayout,
        activeMobilePane: 'sheets',
        isDistractionFree: false,
      };
    });
  },

  setDesktopLayout: (mode) => {
    set({ desktopLayout: mode, isDistractionFree: false });
  },

  setDistractionFree: (active) => {
    set((state) => {
      if (state.isDistractionFree === active) return state;
      return {
        isDistractionFree: active,
      };
    });
  },

  toggleInspector: () => {
    set((state) => ({
      isInspectorOpen: !state.isInspectorOpen,
      isDistractionFree: false,
    }));
  },

  setInspectorOpen: (open) => {
    set({ isInspectorOpen: open });
  },

  setSettingsOpen: (open) => {
    set({ isSettingsOpen: open });
  },

  setProjectSearchOpen: (open) => {
    set((state) => {
      if (!open) {
        return {
          isProjectSearchOpen: false,
          projectSearchQuery: '',
        };
      }
      const isMobileViewport =
        typeof window !== 'undefined' && window.innerWidth < 768;
      return {
        isProjectSearchOpen: true,
        isDistractionFree: false,
        activeMobilePane: isMobileViewport ? 'sheets' : state.activeMobilePane,
        desktopLayout:
          !isMobileViewport && state.desktopLayout === 'editor-only'
            ? 'two-pane'
            : state.desktopLayout,
      };
    });
  },

  setProjectSearchQuery: (query) => {
    set({ projectSearchQuery: query });
  },

  toggleSplitView: () => {
    set((state) => {
      const nextEnabled = !state.isSplitView;
      if (!nextEnabled) {
        return {
          isSplitView: false,
          activeSplitPane: 'primary',
          isDistractionFree: false,
        };
      }

      let primaryId = state.selectedSheetId;
      if (!primaryId || !findItemByUuid(state.binder, primaryId)) {
        const allSheets = collectAllTextSheetsWithFolders(state.binder, {
          includeTrash: false,
        });
        primaryId = allSheets[0]?.sheet.uuid ?? null;
      }

      const existingSecondary =
        state.secondarySheetId &&
        findItemByUuid(state.binder, state.secondarySheetId)?.type === 'Text' &&
        !isInsideTrash(state.binder, state.secondarySheetId)
          ? state.secondarySheetId
          : null;

      const resolvedSecondary =
        existingSecondary ??
        pickFallbackSecondarySheetId(
          state.binder,
          primaryId,
          state.selectedFolderId
        );

      return {
        isSplitView: true,
        selectedSheetId: primaryId,
        secondarySheetId: resolvedSecondary,
        activeSplitPane: 'secondary',
        isDistractionFree: false,
      };
    });
  },

  setSplitView: (enabled) => {
    const cur = get().isSplitView;
    if (cur !== enabled) {
      get().toggleSplitView();
    }
  },

  setSplitDirection: (direction) => {
    set({ splitDirection: direction, isDistractionFree: false });
  },

  setSecondarySheet: (sheetUuid) => {
    const state = get();
    if (sheetUuid) {
      const target = findItemByUuid(state.binder, sheetUuid);
      if (!target || target.type !== 'Text') return;
    }
    set({
      secondarySheetId: sheetUuid,
      isDistractionFree: false,
    });
  },

  setActiveSplitPane: (slot) => {
    set((state) =>
      state.activeSplitPane === slot ? state : { activeSplitPane: slot }
    );
  },

  openInSplitView: (sheetUuid) => {
    const state = get();
    const item = findItemByUuid(state.binder, sheetUuid);
    if (!item || item.type !== 'Text') return;

    let primaryId = state.selectedSheetId;
    if (!primaryId || !findItemByUuid(state.binder, primaryId)) {
      primaryId =
        pickFallbackSecondarySheetId(
          state.binder,
          sheetUuid,
          state.selectedFolderId
        ) ?? sheetUuid;
    }

    set({
      isSplitView: true,
      selectedSheetId: primaryId,
      secondarySheetId: sheetUuid,
      activeSplitPane: 'secondary',
      isDistractionFree: false,
    });
  },

  addRootFolder: (title = '새 폴더') => {
    const state = get();
    const { xmlContent: nextXml, createdItem } = addBinderItemInScrivx(
      state.rawScrivxXml,
      {
        parentUuid: null,
        type: 'Folder',
        title: title.trim() || '새 폴더',
        insertBeforeTrash: true,
      }
    );

    const nextBinder = parseScrivx(nextXml);
    const nextSyncItems = markSyncItemDirty(state.syncItems, {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: resolveScrivxFileRef(state),
      requiresBackup: true,
    });

    set({
      rawScrivxXml: nextXml,
      binder: nextBinder,
      syncItems: nextSyncItems,
      selectedFolderId: createdItem.uuid,
      expandedFolderIds: [...state.expandedFolderIds, createdItem.uuid],
    });

    get().persistSnapshot();
    return createdItem.uuid;
  },

  addSubfolder: (parentFolderUuid, title = '새 폴더') => {
    const state = get();
    if (isInsideTrash(state.binder, parentFolderUuid)) return null;

    const { xmlContent: nextXml, createdItem } = addBinderItemInScrivx(
      state.rawScrivxXml,
      {
        parentUuid: parentFolderUuid,
        type: 'Folder',
        title: title.trim() || '새 폴더',
      }
    );

    const nextBinder = parseScrivx(nextXml);
    const nextSyncItems = markSyncItemDirty(state.syncItems, {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: resolveScrivxFileRef(state),
      requiresBackup: true,
    });

    set({
      rawScrivxXml: nextXml,
      binder: nextBinder,
      syncItems: nextSyncItems,
      expandedFolderIds: Array.from(
        new Set([
          ...state.expandedFolderIds,
          parentFolderUuid,
          createdItem.uuid,
        ])
      ),
    });

    get().persistSnapshot();
    return createdItem.uuid;
  },

  addTextSheet: (parentFolderUuid, title = '제목 없는 시트') => {
    const state = get();
    if (isInsideTrash(state.binder, parentFolderUuid)) return null;

    const { xmlContent: nextXml, createdItem } = addBinderItemInScrivx(
      state.rawScrivxXml,
      {
        parentUuid: parentFolderUuid,
        type: 'Text',
        title: title.trim() || '제목 없는 시트',
      }
    );

    const emptyRtf = encodePlainTextToRtf('');
    const newDoc: DocumentData = {
      uuid: createdItem.uuid,
      content: '',
      synopsis: '',
      notes: '',
    };

    const nextBinder = parseScrivx(nextXml);
    let nextSyncItems = markSyncItemDirty(state.syncItems, {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: resolveScrivxFileRef(state),
      requiresBackup: true,
    });
    nextSyncItems = markSyncItemDirty(nextSyncItems, {
      key: `${createdItem.uuid}:content`,
      kind: 'content',
      uuid: createdItem.uuid,
    });

    set({
      rawScrivxXml: nextXml,
      rawFiles: {
        ...state.rawFiles,
        [createdItem.uuid]: {
          contentRtf: emptyRtf,
          synopsisTxt: '',
          notesRtf: '',
        },
      },
      binder: nextBinder,
      documents: {
        ...state.documents,
        [createdItem.uuid]: newDoc,
      },
      syncItems: nextSyncItems,
      selectedSheetId: createdItem.uuid,
      expandedFolderIds: Array.from(
        new Set([...state.expandedFolderIds, parentFolderUuid])
      ),
      isDistractionFree: false,
    });

    get().persistSnapshot();
    return createdItem.uuid;
  },

  renameBinderItem: (uuid, newTitle, allowRaw = false) => {
    const nextValue = allowRaw ? newTitle : newTitle.trim();
    if (!allowRaw && !nextValue) return;

    const state = get();
    const nextXml = renameBinderItemInScrivx(
      state.rawScrivxXml,
      uuid,
      nextValue,
      formatScrivenerTimestamp()
    );
    const nextBinder = parseScrivx(nextXml);
    const nextSyncItems = markSyncItemDirty(state.syncItems, {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: resolveScrivxFileRef(state),
      requiresBackup: true,
    });

    set({
      rawScrivxXml: nextXml,
      binder: nextBinder,
      syncItems: nextSyncItems,
    });

    get().persistSnapshot();
  },

  deleteBinderItem: (uuid) => {
    const state = get();
    const target = findItemByUuid(state.binder, uuid);
    if (!target || isSystemRootFolder(target.type)) return;

    const { xmlContent: nextXml, permanentlyRemovedUuids } =
      deleteBinderItemInScrivx(state.rawScrivxXml, uuid);
    const nextBinder = parseScrivx(nextXml);

    const nextDocuments = { ...state.documents };
    const nextRawFiles = { ...state.rawFiles };
    const nextSyncItems = markSyncItemDirty(state.syncItems, {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: resolveScrivxFileRef(state),
      requiresBackup: true,
    });

    for (const removedId of permanentlyRemovedUuids) {
      delete nextDocuments[removedId];
      delete nextRawFiles[removedId];
      delete nextSyncItems[`${removedId}:content`];
      delete nextSyncItems[`${removedId}:synopsis`];
      delete nextSyncItems[`${removedId}:notes`];
    }

    let nextSelectedFolderId = state.selectedFolderId;
    const selectedFolderStillExists = findItemByUuid(
      nextBinder,
      nextSelectedFolderId
    );
    if (
      !selectedFolderStillExists ||
      (uuid === state.selectedFolderId &&
        !isInsideTrash(state.binder, state.selectedFolderId))
    ) {
      nextSelectedFolderId = nextBinder[0]?.uuid ?? DEFAULT_DRAFT_ID;
    }

    let nextSelectedSheetId = state.selectedSheetId;
    if (nextSelectedSheetId) {
      const sheetStillExists = findItemByUuid(nextBinder, nextSelectedSheetId);
      const movedSheetIntoTrash =
        !isInsideTrash(state.binder, nextSelectedSheetId) &&
        isInsideTrash(nextBinder, nextSelectedSheetId);
      if (!sheetStillExists || movedSheetIntoTrash) {
        const activeFolder = findItemByUuid(nextBinder, nextSelectedFolderId);
        nextSelectedSheetId = activeFolder
          ? findFirstTextSheet(activeFolder)?.uuid ?? null
          : null;
      }
    }

    let nextSecondarySheetId = state.secondarySheetId;
    if (nextSecondarySheetId) {
      const secExists = findItemByUuid(nextBinder, nextSecondarySheetId);
      const movedSecIntoTrash =
        !isInsideTrash(state.binder, nextSecondarySheetId) &&
        isInsideTrash(nextBinder, nextSecondarySheetId);
      if (!secExists || movedSecIntoTrash) {
        nextSecondarySheetId = pickFallbackSecondarySheetId(
          nextBinder,
          nextSelectedSheetId,
          nextSelectedFolderId
        );
      }
    }

    set({
      rawScrivxXml: nextXml,
      rawFiles: nextRawFiles,
      binder: nextBinder,
      documents: nextDocuments,
      syncItems: nextSyncItems,
      selectedFolderId: nextSelectedFolderId,
      selectedSheetId: nextSelectedSheetId,
      secondarySheetId: nextSecondarySheetId,
    });

    if (state.storageKind === 'local' && state.localProjectRoot) {
      for (const id of permanentlyRemovedUuids) {
        pendingLocalDeletedUuids.add(id);
      }
    } else if (
      permanentlyRemovedUuids.length > 0 &&
      state.storageKind === 'gdrive' &&
      state.driveMapping &&
      state.driveStatus.connected &&
      state.driveStatus.isOnline &&
      state.settings.autoSaveEnabled
    ) {
      const client = get().getDriveClient();
      if (client) {
        const gdriveProvider = new GoogleDriveStorageProvider(
          client,
          state.driveMapping
        );
        const projId = state.driveMapping.projectFolderId;
        void Promise.all(
          permanentlyRemovedUuids.map((id) =>
            gdriveProvider.deleteDoc(projId, id).catch(() => undefined)
          )
        );
      }
    } else if (
      permanentlyRemovedUuids.length > 0 &&
      state.storageKind === 'dropbox' &&
      state.dropboxMapping &&
      state.dropboxStatus.connected &&
      state.dropboxStatus.isOnline &&
      state.settings.autoSaveEnabled
    ) {
      const dbxClient = get().getDropboxClient();
      if (dbxClient) {
        const dbxProvider = new DropboxStorageProvider(
          dbxClient,
          state.dropboxMapping
        );
        const projRoot = state.dropboxMapping.projectRoot;
        void Promise.all(
          permanentlyRemovedUuids.map((id) =>
            dbxProvider.deleteDoc(projRoot, id).catch(() => undefined)
          )
        );
      }
    }

    get().persistSnapshot();
  },

  moveBinderItem: (uuid, direction) => {
    const state = get();
    const nextXml = moveBinderItemInScrivx(state.rawScrivxXml, uuid, direction);
    const nextBinder = parseScrivx(nextXml);
    const nextSyncItems = markSyncItemDirty(state.syncItems, {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: resolveScrivxFileRef(state),
      requiresBackup: true,
    });

    set({
      rawScrivxXml: nextXml,
      binder: nextBinder,
      syncItems: nextSyncItems,
    });

    get().persistSnapshot();
  },

  reorderBinderItem: (draggedUuid, targetUuid, position) => {
    const state = get();
    const nextXml = reorderBinderItemInScrivx(
      state.rawScrivxXml,
      draggedUuid,
      targetUuid,
      position
    );
    if (nextXml === state.rawScrivxXml) return;

    const nextBinder = parseScrivx(nextXml);
    const nextSyncItems = markSyncItemDirty(state.syncItems, {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: resolveScrivxFileRef(state),
      requiresBackup: true,
    });

    set({
      rawScrivxXml: nextXml,
      binder: nextBinder,
      syncItems: nextSyncItems,
    });

    get().persistSnapshot();
  },

  moveBinderItemToFolder: (uuid, destinationFolderUuid) => {
    const state = get();
    const target = findItemByUuid(state.binder, uuid);
    if (!target || isSystemRootFolder(target.type)) return false;

    const nextXml = moveBinderItemToFolderInScrivx(
      state.rawScrivxXml,
      uuid,
      destinationFolderUuid
    );
    if (nextXml === state.rawScrivxXml) return false;

    const nextBinder = parseScrivx(nextXml);
    const nextSyncItems = markSyncItemDirty(state.syncItems, {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: resolveScrivxFileRef(state),
      requiresBackup: true,
    });

    const destAncestors = destinationFolderUuid
      ? [
          ...(getAncestorIds(nextBinder, destinationFolderUuid) ?? []),
          destinationFolderUuid,
        ]
      : [];
    const nextExpanded = Array.from(
      new Set([...state.expandedFolderIds, ...destAncestors])
    );

    set({
      rawScrivxXml: nextXml,
      binder: nextBinder,
      syncItems: nextSyncItems,
      expandedFolderIds: nextExpanded,
    });

    get().persistSnapshot();
    return true;
  },

  restoreBinderItemFromTrash: (uuid, destinationFolderUuid) => {
    const state = get();
    if (!isInsideTrash(state.binder, uuid)) return false;

    const fallbackDraftUuid =
      state.binder.find((b) => b.type === 'DraftFolder')?.uuid ??
      state.binder.find((b) => b.type !== 'TrashFolder')?.uuid ??
      null;
    const targetFolderUuid =
      destinationFolderUuid !== undefined
        ? destinationFolderUuid
        : fallbackDraftUuid;
    if (!targetFolderUuid) return false;

    return get().moveBinderItemToFolder(uuid, targetFolderUuid);
  },

  emptyTrash: () => {
    const state = get();
    const trash = state.binder.find((i) => i.type === 'TrashFolder');
    if (!trash || trash.children.length === 0) return;

    const { xmlContent: nextXml, permanentlyRemovedUuids } = emptyTrashInScrivx(
      state.rawScrivxXml
    );
    const nextBinder = parseScrivx(nextXml);

    const nextDocuments = { ...state.documents };
    const nextRawFiles = { ...state.rawFiles };
    const nextSyncItems = markSyncItemDirty(state.syncItems, {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: resolveScrivxFileRef(state),
      requiresBackup: true,
    });

    for (const id of permanentlyRemovedUuids) {
      delete nextDocuments[id];
      delete nextRawFiles[id];
      delete nextSyncItems[`${id}:content`];
      delete nextSyncItems[`${id}:synopsis`];
      delete nextSyncItems[`${id}:notes`];
    }

    const nextSelectedFolderId = permanentlyRemovedUuids.includes(
      state.selectedFolderId
    )
      ? trash.uuid
      : state.selectedFolderId;
    const nextSelectedSheetId =
      state.selectedSheetId &&
      permanentlyRemovedUuids.includes(state.selectedSheetId)
        ? null
        : state.selectedSheetId;
    const nextSecondarySheetId =
      state.secondarySheetId &&
      permanentlyRemovedUuids.includes(state.secondarySheetId)
        ? pickFallbackSecondarySheetId(
            nextBinder,
            nextSelectedSheetId,
            nextSelectedFolderId
          )
        : state.secondarySheetId;

    set({
      rawScrivxXml: nextXml,
      rawFiles: nextRawFiles,
      binder: nextBinder,
      documents: nextDocuments,
      syncItems: nextSyncItems,
      selectedFolderId: nextSelectedFolderId,
      selectedSheetId: nextSelectedSheetId,
      secondarySheetId: nextSecondarySheetId,
    });

    if (state.storageKind === 'local' && state.localProjectRoot) {
      for (const id of permanentlyRemovedUuids) {
        pendingLocalDeletedUuids.add(id);
      }
    } else if (
      permanentlyRemovedUuids.length > 0 &&
      state.storageKind === 'gdrive' &&
      state.driveMapping &&
      state.driveStatus.connected &&
      state.driveStatus.isOnline &&
      state.settings.autoSaveEnabled
    ) {
      const client = get().getDriveClient();
      if (client) {
        const gdriveProvider = new GoogleDriveStorageProvider(
          client,
          state.driveMapping
        );
        const projId = state.driveMapping.projectFolderId;
        void Promise.all(
          permanentlyRemovedUuids.map((id) =>
            gdriveProvider.deleteDoc(projId, id).catch(() => undefined)
          )
        );
      }
    } else if (
      permanentlyRemovedUuids.length > 0 &&
      state.storageKind === 'dropbox' &&
      state.dropboxMapping &&
      state.dropboxStatus.connected &&
      state.dropboxStatus.isOnline &&
      state.settings.autoSaveEnabled
    ) {
      const dbxClient = get().getDropboxClient();
      if (dbxClient) {
        const dbxProvider = new DropboxStorageProvider(
          dbxClient,
          state.dropboxMapping
        );
        const projRoot = state.dropboxMapping.projectRoot;
        void Promise.all(
          permanentlyRemovedUuids.map((id) =>
            dbxProvider.deleteDoc(projRoot, id).catch(() => undefined)
          )
        );
      }
    }

    get().persistSnapshot();
  },

  updateSheetContent: (uuid, content, contentFormats) => {
    set((state) => {
      const upperUuid = uuid.toUpperCase();
      const existingDoc = state.documents[uuid] ?? {
        uuid,
        content: '',
        contentFormats: [],
        synopsis: '',
        notes: '',
      };
      const existingRaw = state.rawFiles[uuid] ?? {
        contentRtf: '',
        synopsisTxt: existingDoc.synopsis,
        notesRtf: existingDoc.notes
          ? encodePlainTextToRtf(existingDoc.notes)
          : '',
      };

      const nextFormats = contentFormats
        ? normalizeInlineFormatSpans(contentFormats, content.length)
        : [];
      const encodedRtf = encodePlainTextToRtf(content, nextFormats);
      const nextXml = touchBinderItemModifiedInScrivx(state.rawScrivxXml, uuid);

      let nextSyncItems = markSyncItemDirty(state.syncItems, {
        key: `${upperUuid}:content`,
        kind: 'content',
        uuid: upperUuid,
        fileId: resolveDocFileRef(state, upperUuid, 'content'),
      });
      nextSyncItems = markSyncItemDirty(nextSyncItems, {
        key: '__scrivx__',
        kind: 'scrivx',
        fileId: resolveScrivxFileRef(state),
        requiresBackup: false,
      });

      return {
        rawScrivxXml: nextXml,
        rawFiles: {
          ...state.rawFiles,
          [uuid]: {
            ...existingRaw,
            contentRtf: encodedRtf,
          },
        },
        documents: {
          ...state.documents,
          [uuid]: {
            ...existingDoc,
            content,
            contentFormats: nextFormats,
          },
        },
        binder: touchItemModified(state.binder, uuid),
        syncItems: nextSyncItems,
      };
    });

    get().persistSnapshot();
  },

  updateSheetSynopsis: (uuid, synopsis) => {
    set((state) => {
      const upperUuid = uuid.toUpperCase();
      const existingDoc = state.documents[uuid] ?? {
        uuid,
        content: '',
        synopsis: '',
        notes: '',
      };
      const existingRaw = state.rawFiles[uuid] ?? {
        contentRtf: encodePlainTextToRtf(
          existingDoc.content,
          existingDoc.contentFormats
        ),
        synopsisTxt: '',
        notesRtf: existingDoc.notes
          ? encodePlainTextToRtf(existingDoc.notes)
          : '',
      };

      const nextXml = touchBinderItemModifiedInScrivx(state.rawScrivxXml, uuid);

      let nextSyncItems = markSyncItemDirty(state.syncItems, {
        key: `${upperUuid}:synopsis`,
        kind: 'synopsis',
        uuid: upperUuid,
        fileId: resolveDocFileRef(state, upperUuid, 'synopsis'),
      });
      nextSyncItems = markSyncItemDirty(nextSyncItems, {
        key: '__scrivx__',
        kind: 'scrivx',
        fileId: resolveScrivxFileRef(state),
        requiresBackup: false,
      });

      return {
        rawScrivxXml: nextXml,
        rawFiles: {
          ...state.rawFiles,
          [uuid]: {
            ...existingRaw,
            synopsisTxt: synopsis,
          },
        },
        documents: {
          ...state.documents,
          [uuid]: {
            ...existingDoc,
            synopsis,
          },
        },
        binder: touchItemModified(state.binder, uuid),
        syncItems: nextSyncItems,
      };
    });

    get().persistSnapshot();
  },

  updateSheetNotes: (uuid, notes) => {
    set((state) => {
      const upperUuid = uuid.toUpperCase();
      const existingDoc = state.documents[uuid] ?? {
        uuid,
        content: '',
        synopsis: '',
        notes: '',
      };
      const existingRaw = state.rawFiles[uuid] ?? {
        contentRtf: encodePlainTextToRtf(
          existingDoc.content,
          existingDoc.contentFormats
        ),
        synopsisTxt: existingDoc.synopsis,
        notesRtf: '',
      };

      const encodedNotesRtf = notes ? encodePlainTextToRtf(notes) : '';
      const nextXml = touchBinderItemModifiedInScrivx(state.rawScrivxXml, uuid);

      let nextSyncItems = markSyncItemDirty(state.syncItems, {
        key: `${upperUuid}:notes`,
        kind: 'notes',
        uuid: upperUuid,
        fileId: resolveDocFileRef(state, upperUuid, 'notes'),
      });
      nextSyncItems = markSyncItemDirty(nextSyncItems, {
        key: '__scrivx__',
        kind: 'scrivx',
        fileId: resolveScrivxFileRef(state),
        requiresBackup: false,
      });

      return {
        rawScrivxXml: nextXml,
        rawFiles: {
          ...state.rawFiles,
          [uuid]: {
            ...existingRaw,
            notesRtf: encodedNotesRtf,
          },
        },
        documents: {
          ...state.documents,
          [uuid]: {
            ...existingDoc,
            notes,
          },
        },
        binder: touchItemModified(state.binder, uuid),
        syncItems: nextSyncItems,
      };
    });

    get().persistSnapshot();
  },

  updateSettings: (partial) => {
    const prev = get().settings;
    const next = normalizeEditorSettings(partial, prev);
    void saveSettingsToDb(next);
    set({ settings: next });

    const autoSaveChanged =
      prev.autoSaveEnabled !== next.autoSaveEnabled ||
      prev.autoSaveIntervalSec !== next.autoSaveIntervalSec;

    if (autoSaveChanged) {
      if (!next.autoSaveEnabled) {
        if (syncDebounceTimer) {
          clearTimeout(syncDebounceTimer);
          syncDebounceTimer = null;
        }
      } else {
        const state = get();
        const hasDirty =
          countDirtyItems(state.syncItems) > 0 ||
          pendingLocalDeletedUuids.size > 0;
        if (hasDirty) {
          get().persistSnapshot({ scheduleSync: true, resetTimer: true });
        }
      }
    }
  },

  cycleCounterMode: () => {
    const order: EditorSettings['counterMode'][] = [
      'chars',
      'charsNoSpace',
      'words',
    ];
    const current = get().settings.counterMode;
    const nextMode = order[(order.indexOf(current) + 1) % order.length];
    get().updateSettings({ counterMode: nextMode });
  },

  toggleDriveConnectionDemo: () => {
    const state = get();
    if (state.driveStatus.connected) {
      state.disconnectGoogleDrive();
    } else {
      void state.connectDemoCloudDrive();
    }
  },
}));
