import { openDB, DBSchema, IDBPDatabase } from 'idb';
import {
  BinderItem,
  CustomFontMeta,
  DocumentData,
  DropboxProjectMapping,
  DriveProjectMapping,
  EditorSettings,
  StorageBackendKind,
  SyncItemRecord,
} from '../types/scrivener';
import { RawScrivenerDocFiles } from '../data/mockScrivenerProject';

export interface CachedProjectSnapshot {
  id: string;
  projectName: string;
  storageKind?: StorageBackendKind;
  localProjectRoot?: string | null;
  rawScrivxXml?: string;
  rawFiles?: Record<string, RawScrivenerDocFiles>;
  binder: BinderItem[];
  documents: Record<string, DocumentData>;
  selectedFolderId: string;
  selectedSheetId: string | null;
  expandedFolderIds: string[];
  driveMapping?: DriveProjectMapping | null;
  dropboxMapping?: DropboxProjectMapping | null;
  syncItems?: Record<string, SyncItemRecord>;
  updatedAt: string;
}

export interface StoredCustomFontRecord extends CustomFontMeta {
  data: ArrayBuffer;
}

export interface StoredSyncQueueRecord extends SyncItemRecord {
  id: string; // `${projectKey}::${key}`
  projectKey: string;
}

interface EmergencyFlushWalPayload {
  projectKey: string;
  snapshot: CachedProjectSnapshot;
  dirtyQueue: StoredSyncQueueRecord[];
}

interface ScrivAppDB extends DBSchema {
  projects: {
    key: string;
    value: CachedProjectSnapshot;
  };
  settings: {
    key: string;
    value: EditorSettings;
  };
  custom_fonts: {
    key: string;
    value: StoredCustomFontRecord;
  };
  sync_queue: {
    key: string;
    value: StoredSyncQueueRecord;
  };
}

const DB_NAME = 'scrivapp-storage';
const DB_VERSION = 3;
export const EMERGENCY_FLUSH_STORAGE_KEY = 'scrivapp-emergency-flush-v1';
export const EDITOR_SETTINGS_STORAGE_KEY = 'scrivapp-editor-settings-v1';

let dbPromise: Promise<IDBPDatabase<ScrivAppDB>> | null = null;
let cachedDbInstance: IDBPDatabase<ScrivAppDB> | null = null;

// In-memory fallback for environments without IndexedDB (e.g. headless unit tests)
const memoryProjects = new Map<string, CachedProjectSnapshot>();
const memorySyncQueue = new Map<string, StoredSyncQueueRecord>();
let memorySettings: EditorSettings | undefined;

function isIndexedDbSupported(): boolean {
  return typeof indexedDB !== 'undefined';
}

function getDb(): Promise<IDBPDatabase<ScrivAppDB>> {
  if (!dbPromise) {
    dbPromise = openDB<ScrivAppDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          db.createObjectStore('projects', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
        if (!db.objectStoreNames.contains('custom_fonts')) {
          db.createObjectStore('custom_fonts', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('sync_queue')) {
          db.createObjectStore('sync_queue', { keyPath: 'id' });
        }
      },
    }).then((db) => {
      cachedDbInstance = db;
      return db;
    });
  }
  return dbPromise;
}

const ACTIVE_PROJECT_KEY = 'active-mock-project';
const USER_SETTINGS_KEY = 'editor-settings';

function readEmergencyFlushWal(): EmergencyFlushWalPayload | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(EMERGENCY_FLUSH_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as EmergencyFlushWalPayload;
      if (parsed && parsed.snapshot && parsed.projectKey) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeEmergencyFlushWal(payload: EmergencyFlushWalPayload | null): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (!payload) {
        window.localStorage.removeItem(EMERGENCY_FLUSH_STORAGE_KEY);
      } else {
        window.localStorage.setItem(
          EMERGENCY_FLUSH_STORAGE_KEY,
          JSON.stringify(payload)
        );
      }
    }
  } catch {
    // ignore quota errors
  }
}

export async function loadCachedProject(
  projectKey: string = ACTIVE_PROJECT_KEY
): Promise<CachedProjectSnapshot | undefined> {
  const wal = readEmergencyFlushWal();
  const walMatchesKey =
    wal &&
    (projectKey === ACTIVE_PROJECT_KEY || wal.projectKey === projectKey);

  if (!isIndexedDbSupported()) {
    const mem = memoryProjects.get(projectKey);
    if (
      walMatchesKey &&
      (!mem || Date.parse(wal.snapshot.updatedAt) >= Date.parse(mem.updatedAt))
    ) {
      return wal.snapshot;
    }
    return mem;
  }

  try {
    const db = await getDb();
    const stored = await db.get('projects', projectKey);
    if (
      walMatchesKey &&
      (!stored ||
        Date.parse(wal.snapshot.updatedAt) >= Date.parse(stored.updatedAt))
    ) {
      // Promote emergency WAL snapshot into IndexedDB and clear temporary WAL
      await db.put('projects', { ...wal.snapshot, id: ACTIVE_PROJECT_KEY });
      if (wal.projectKey !== ACTIVE_PROJECT_KEY) {
        await db.put('projects', { ...wal.snapshot, id: wal.projectKey });
      }
      if (wal.dirtyQueue.length > 0) {
        const tx = db.transaction('sync_queue', 'readwrite');
        for (const rec of wal.dirtyQueue) {
          await tx.store.put(rec);
        }
        await tx.done;
      }
      writeEmergencyFlushWal(null);
      return wal.snapshot;
    }
    return stored;
  } catch (err) {
    console.warn('IndexedDB loadCachedProject fallback:', err);
    return walMatchesKey ? wal.snapshot : memoryProjects.get(projectKey);
  }
}

export async function saveCachedProject(
  snapshot: Omit<CachedProjectSnapshot, 'id' | 'updatedAt'>,
  projectKey?: string
): Promise<void> {
  const updatedAt = new Date().toISOString();
  const activeRecord: CachedProjectSnapshot = {
    ...snapshot,
    id: ACTIVE_PROJECT_KEY,
    updatedAt,
  };
  memoryProjects.set(ACTIVE_PROJECT_KEY, activeRecord);
  if (projectKey && projectKey !== ACTIVE_PROJECT_KEY) {
    memoryProjects.set(projectKey, {
      ...snapshot,
      id: projectKey,
      updatedAt,
    });
  }

  if (!isIndexedDbSupported()) return;
  try {
    const db = await getDb();
    await db.put('projects', activeRecord);
    if (projectKey && projectKey !== ACTIVE_PROJECT_KEY) {
      await db.put('projects', {
        ...snapshot,
        id: projectKey,
        updatedAt,
      });
    }
  } catch (err) {
    console.warn('IndexedDB saveCachedProject fallback:', err);
  }
}

/**
 * Step 6 Section 2: Immediate Emergency Flush to Local IndexedDB (+ synchronous WAL)
 * Invoked when closing the app (`beforeunload`, `pagehide`, Android `visibilitychange`, Tauri `onCloseRequested`)
 * while unsynced edits exist so zero characters can ever be lost.
 */
export async function flushProjectAndQueueImmediate(
  snapshot: Omit<CachedProjectSnapshot, 'id' | 'updatedAt'>,
  projectKey: string,
  syncItems: Record<string, SyncItemRecord>
): Promise<void> {
  const updatedAt = new Date().toISOString();
  const activeRecord: CachedProjectSnapshot = {
    ...snapshot,
    id: ACTIVE_PROJECT_KEY,
    updatedAt,
  };
  const keyedRecord: CachedProjectSnapshot = {
    ...snapshot,
    id: projectKey,
    updatedAt,
  };

  // 1. Synchronous in-memory + localStorage WAL commit (0ms latency, survives abrupt unload)
  memoryProjects.set(ACTIVE_PROJECT_KEY, activeRecord);
  if (projectKey !== ACTIVE_PROJECT_KEY) {
    memoryProjects.set(projectKey, keyedRecord);
  }

  for (const existingKey of Array.from(memorySyncQueue.keys())) {
    if (existingKey.startsWith(`${projectKey}::`)) {
      memorySyncQueue.delete(existingKey);
    }
  }
  const dirtyQueue: StoredSyncQueueRecord[] = Object.values(syncItems)
    .filter((item) => item.dirty)
    .map((item) => {
      const id = `${projectKey}::${item.key}`;
      const record: StoredSyncQueueRecord = { ...item, id, projectKey };
      memorySyncQueue.set(id, record);
      return record;
    });

  writeEmergencyFlushWal({
    projectKey,
    snapshot: keyedRecord,
    dirtyQueue,
  });

  if (!isIndexedDbSupported()) return;

  try {
    // Open transaction synchronously if cachedDbInstance is already initialized!
    const db = cachedDbInstance ?? (await getDb());
    const tx = db.transaction(['projects', 'sync_queue'], 'readwrite');
    const projectsStore = tx.objectStore('projects');
    const queueStore = tx.objectStore('sync_queue');

    void projectsStore.put(activeRecord);
    if (projectKey !== ACTIVE_PROJECT_KEY) {
      void projectsStore.put(keyedRecord);
    }

    const existingQueue = await queueStore.getAll();
    for (const rec of existingQueue) {
      if (rec.projectKey === projectKey) {
        void queueStore.delete(rec.id);
      }
    }
    for (const rec of dirtyQueue) {
      void queueStore.put(rec);
    }

    await tx.done;
    writeEmergencyFlushWal(null);
  } catch (err) {
    console.warn('IndexedDB flushProjectAndQueueImmediate fallback (WAL preserved):', err);
  }
}

export async function clearCachedProject(
  projectKey?: string
): Promise<void> {
  memoryProjects.delete(ACTIVE_PROJECT_KEY);
  if (projectKey) memoryProjects.delete(projectKey);
  writeEmergencyFlushWal(null);

  if (!isIndexedDbSupported()) return;
  try {
    const db = await getDb();
    await db.delete('projects', ACTIVE_PROJECT_KEY);
    if (projectKey) {
      await db.delete('projects', projectKey);
    }
  } catch (err) {
    console.warn('IndexedDB clearCachedProject fallback:', err);
  }
}

/**
 * Step 6 Section 1.3: Clears all offline project & sync_queue caches in IndexedDB
 */
export async function clearAllOfflineCachesFromDb(): Promise<void> {
  memoryProjects.clear();
  memorySyncQueue.clear();
  writeEmergencyFlushWal(null);

  if (!isIndexedDbSupported()) return;
  try {
    const db = await getDb();
    const tx = db.transaction(['projects', 'sync_queue'], 'readwrite');
    await tx.objectStore('projects').clear();
    await tx.objectStore('sync_queue').clear();
    await tx.done;
  } catch (err) {
    console.warn('IndexedDB clearAllOfflineCachesFromDb fallback:', err);
  }
}

/**
 * Sync Queue persistence in IndexedDB `sync_queue` store (direction/5.md Section 2.2)
 */
export async function syncQueueRecordsToDb(
  projectKey: string,
  syncItems: Record<string, SyncItemRecord>
): Promise<void> {
  for (const existingKey of Array.from(memorySyncQueue.keys())) {
    if (existingKey.startsWith(`${projectKey}::`)) {
      memorySyncQueue.delete(existingKey);
    }
  }
  const dirtyEntries = Object.values(syncItems).filter((item) => item.dirty);
  for (const item of dirtyEntries) {
    const id = `${projectKey}::${item.key}`;
    memorySyncQueue.set(id, { ...item, id, projectKey });
  }

  if (!isIndexedDbSupported()) return;
  try {
    const db = await getDb();
    const tx = db.transaction('sync_queue', 'readwrite');
    const all = await tx.store.getAll();
    for (const rec of all) {
      if (rec.projectKey === projectKey) {
        await tx.store.delete(rec.id);
      }
    }
    for (const item of dirtyEntries) {
      const id = `${projectKey}::${item.key}`;
      await tx.store.put({
        ...item,
        id,
        projectKey,
      });
    }
    await tx.done;
  } catch (err) {
    console.warn('IndexedDB syncQueueRecordsToDb fallback:', err);
  }
}

export async function loadDirtySyncQueueFromDb(
  projectKey: string
): Promise<StoredSyncQueueRecord[]> {
  const wal = readEmergencyFlushWal();
  if (wal && wal.projectKey === projectKey && wal.dirtyQueue.length > 0) {
    return wal.dirtyQueue;
  }

  if (!isIndexedDbSupported()) {
    return Array.from(memorySyncQueue.values()).filter(
      (r) => r.projectKey === projectKey && r.dirty
    );
  }
  try {
    const db = await getDb();
    const all = await db.getAll('sync_queue');
    return all.filter((r) => r.projectKey === projectKey && r.dirty);
  } catch (err) {
    console.warn('IndexedDB loadDirtySyncQueueFromDb fallback:', err);
    return Array.from(memorySyncQueue.values()).filter(
      (r) => r.projectKey === projectKey && r.dirty
    );
  }
}

function readSettingsFromLocalStorage(): Partial<EditorSettings> | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(EDITOR_SETTINGS_STORAGE_KEY);
      if (!raw) return undefined;
      const parsed = JSON.parse(raw) as Partial<EditorSettings>;
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return undefined;
}

function writeSettingsToLocalStorage(settings: EditorSettings): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        EDITOR_SETTINGS_STORAGE_KEY,
        JSON.stringify(settings)
      );
    }
  } catch {
    // ignore quota errors
  }
}

export async function loadSavedSettings(): Promise<Partial<EditorSettings> | undefined> {
  const localStored = readSettingsFromLocalStorage();
  if (!isIndexedDbSupported()) {
    return localStored ?? memorySettings;
  }
  try {
    const db = await getDb();
    const idbSettings = await db.get('settings', USER_SETTINGS_KEY);
    return idbSettings ?? localStored ?? memorySettings;
  } catch (err) {
    console.warn('IndexedDB loadSavedSettings fallback:', err);
    return localStored ?? memorySettings;
  }
}

export async function saveSettingsToDb(settings: EditorSettings): Promise<void> {
  memorySettings = settings;
  writeSettingsToLocalStorage(settings);
  if (!isIndexedDbSupported()) return;
  try {
    const db = await getDb();
    await db.put('settings', settings, USER_SETTINGS_KEY);
  } catch (err) {
    console.warn('IndexedDB saveSettingsToDb fallback:', err);
  }
}

export async function clearSavedSettingsFromDb(): Promise<void> {
  memorySettings = undefined;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(EDITOR_SETTINGS_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  if (!isIndexedDbSupported()) return;
  try {
    const db = await getDb();
    await db.delete('settings', USER_SETTINGS_KEY);
  } catch (err) {
    console.warn('IndexedDB clearSavedSettingsFromDb fallback:', err);
  }
}

/**
 * Custom Fonts persistence in IndexedDB `custom_fonts` store
 */
export async function saveCustomFontToDb(
  record: StoredCustomFontRecord
): Promise<void> {
  if (!isIndexedDbSupported()) return;
  try {
    const db = await getDb();
    await db.put('custom_fonts', record);
  } catch (err) {
    console.warn('IndexedDB saveCustomFontToDb fallback:', err);
  }
}

export async function loadAllCustomFontsFromDb(): Promise<
  StoredCustomFontRecord[]
> {
  if (!isIndexedDbSupported()) return [];
  try {
    const db = await getDb();
    return await db.getAll('custom_fonts');
  } catch (err) {
    console.warn('IndexedDB loadAllCustomFontsFromDb fallback:', err);
    return [];
  }
}

export async function deleteCustomFontFromDb(id: string): Promise<void> {
  if (!isIndexedDbSupported()) return;
  try {
    const db = await getDb();
    await db.delete('custom_fonts', id);
  } catch (err) {
    console.warn('IndexedDB deleteCustomFontFromDb fallback:', err);
  }
}
