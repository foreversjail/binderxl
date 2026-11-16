import type {
  EntryMetadata,
  EntryMetadataWithUri,
  FsUri,
  OpenDirPickerOptions,
} from 'tauri-plugin-android-fs-api';
import {
  EMPTY_SCRIVX_XML,
  RawScrivenerDocFiles,
} from '../../data/mockScrivenerProject';
import {
  AppLocale,
  BinderItem,
  detectDeviceLocale,
  DocumentData,
} from '../../types/scrivener';
import { formatBackupTimestamp } from '../drive/googleDriveApi';
import { MESSAGES } from '../i18n/messages';
import {
  assertSafeScrivenerUuid,
  decodeRtf,
  decodeRtfToPlainText,
  parseScrivx,
} from '../scrivener';
import {
  loadRecentLocalProjects,
  removeRecentLocalProject,
} from './recentLocalProjects';
import { StorageProjectSummary, StorageProvider } from './types';

const MAX_LOCAL_SCRIVX_BACKUPS = 5;
const LOCAL_DOC_READ_CONCURRENCY = 8;
export const ANDROID_SAF_ROOTS_STORAGE_KEY = 'binderxl-android-saf-roots-v1';
export const ANDROID_SAF_SCHEME = 'saf:///';

/**
 * Forces Android's native SAF directory picker (`DocumentsUI`) to:
 * 1) Show on-device local storage only (`Intent.EXTRA_LOCAL_ONLY = true`), hiding Google Drive / cloud apps.
 * 2) Always open directly at the primary internal storage root (`VolumeTop`) instead of a last-used cloud provider.
 */
export const ANDROID_LOCAL_DIR_PICKER_OPTIONS: OpenDirPickerOptions = {
  localOnly: true,
  initialLocation: {
    type: 'VolumeTop',
  },
};

/**
 * Whitelist of genuine on-device Android SAF `DocumentsProvider` authorities
 * (Internal Shared Storage, physical SD/USB volumes, and system Downloads storage).
 */
export const ALLOWED_LOCAL_ANDROID_SAF_AUTHORITIES = new Set([
  'com.android.externalstorage.documents',
  'com.android.providers.downloads.documents',
]);

export type AndroidSafUriOrigin =
  | 'local'
  | 'google-drive'
  | 'external-cloud'
  | 'non-saf';

export function extractAndroidSafAuthority(rawUri: string): string | null {
  const match = rawUri.trim().match(/^content:\/\/([^/?#]+)/i);
  if (!match || !match[1]) return null;
  try {
    return decodeURIComponent(match[1]).toLowerCase();
  } catch {
    return match[1].toLowerCase();
  }
}

export function classifyAndroidSafUriOrigin(
  rawUri: string
): AndroidSafUriOrigin {
  const authority = extractAndroidSafAuthority(rawUri);
  if (!authority) {
    return 'non-saf';
  }
  if (ALLOWED_LOCAL_ANDROID_SAF_AUTHORITIES.has(authority)) {
    return 'local';
  }
  if (
    authority.startsWith('com.google.android.apps.docs') ||
    authority.includes('google.android.apps.docs') ||
    authority.includes('gdrive')
  ) {
    return 'google-drive';
  }
  return 'external-cloud';
}

export class DisallowedNonLocalUriError extends Error {
  public readonly reason: 'google-drive' | 'external-cloud';
  public readonly authority: string | null;

  constructor(
    reason: 'google-drive' | 'external-cloud',
    authority: string | null = null,
    locale: AppLocale = detectDeviceLocale()
  ) {
    const msg =
      reason === 'google-drive'
        ? MESSAGES[locale].explorer.blockedGoogleDriveInLocalError
        : MESSAGES[locale].explorer.blockedExternalCloudInLocalError;
    super(msg);
    this.name = 'DisallowedNonLocalUriError';
    this.reason = reason;
    this.authority = authority;
  }
}

export function assertAllowedLocalAndroidPathOrUri(
  rawUriOrPath: string
): void {
  const origin = classifyAndroidSafUriOrigin(rawUriOrPath);
  if (origin === 'google-drive' || origin === 'external-cloud') {
    throw new DisallowedNonLocalUriError(
      origin,
      extractAndroidSafAuthority(rawUriOrPath)
    );
  }
}

export function assertAllowedLocalSafFsUri(fsUri: FsUri): void {
  assertAllowedLocalAndroidPathOrUri(fsUri.uri);
  if (fsUri.documentTopTreeUri) {
    assertAllowedLocalAndroidPathOrUri(fsUri.documentTopTreeUri);
  }
}

export interface LocalDirEntry {
  name: string;
  isDirectory: boolean;
  isFile: boolean;
}

export interface LocalFileStat {
  mtime: string | null;
  isDirectory: boolean;
}

/**
 * Subset of `tauri-plugin-android-fs-api` used by `TauriPluginFsBackend` on Android SAF
 * (`ACTION_OPEN_DOCUMENT_TREE` directory picker + recursive SAF DocumentFile I/O).
 */
export interface AndroidSafApiAdapter {
  isAndroid(): boolean;
  showOpenDirPicker(options?: OpenDirPickerOptions): Promise<FsUri | null>;
  persistPickerUriPermission(uri: FsUri): Promise<void>;
  getName(uri: FsUri): Promise<string>;
  getMetadata(uri: FsUri): Promise<EntryMetadata>;
  readDir(uri: FsUri): Promise<EntryMetadataWithUri[]>;
  createDir(baseDirUri: FsUri, relativePath: string): Promise<FsUri>;
  createNewFile(
    baseDirUri: FsUri,
    relativePath: string,
    mimeType: string | null
  ): Promise<FsUri>;
  readTextFile(uri: FsUri): Promise<string>;
  writeTextFile(uri: FsUri, data: string): Promise<void>;
  removeFile(uri: FsUri): Promise<void>;
  removeDirAll(uri: FsUri): Promise<void>;
  removeEmptyDir?(uri: FsUri): Promise<void>;
}

/**
 * Low-level local filesystem adapter so `LocalFileSystemStorageProvider` runs natively
 * over `tauri-plugin-android-fs` (Android SAF Folder Picker) + `@tauri-apps/plugin-fs` /
 * `@tauri-apps/plugin-dialog` (Desktop) AND supports deterministic virtual disk testing in Vitest.
 */
export interface LocalFsBackend {
  pickDirectory(title?: string): Promise<string | null>;
  authorizeProjectDirectory?(dirPath: string): Promise<string>;
  readDir(dirPath: string): Promise<LocalDirEntry[]>;
  readTextFile(filePath: string): Promise<string>;
  writeTextFile(filePath: string, content: string): Promise<void>;
  mkdir(dirPath: string, recursive?: boolean): Promise<void>;
  remove(targetPath: string, recursive?: boolean): Promise<void>;
  exists(targetPath: string): Promise<boolean>;
  stat(targetPath: string): Promise<LocalFileStat>;
}

export function isSafVirtualPath(targetPath: string): boolean {
  return targetPath.trim().startsWith(ANDROID_SAF_SCHEME);
}

function normalizeSafVirtualPath(targetPath: string): string {
  const rest = targetPath
    .trim()
    .slice(ANDROID_SAF_SCHEME.length)
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  return `${ANDROID_SAF_SCHEME}${rest}`;
}

export function loadPersistedSafRoots(): Record<string, FsUri> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(ANDROID_SAF_ROOTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, FsUri>;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

export function savePersistedSafRoot(virtualRoot: string, uri: FsUri): void {
  assertAllowedLocalSafFsUri(uri);
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const current = loadPersistedSafRoots();
    current[normalizeSafVirtualPath(virtualRoot)] = uri;
    window.localStorage.setItem(
      ANDROID_SAF_ROOTS_STORAGE_KEY,
      JSON.stringify(current)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function deletePersistedSafRoot(virtualRoot: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const current = loadPersistedSafRoots();
    const normKey = normalizeSafVirtualPath(virtualRoot);
    let changed = false;
    for (const key of Object.keys(current)) {
      if (normalizeSafVirtualPath(key) === normKey) {
        delete current[key];
        changed = true;
      }
    }
    if (changed) {
      window.localStorage.setItem(
        ANDROID_SAF_ROOTS_STORAGE_KEY,
        JSON.stringify(current)
      );
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Purges any previously saved non-local (e.g. Google Drive / cloud SAF provider) entries
 * from `binderxl-android-saf-roots-v1` and `recentLocalProjects`, returning purged `saf:///...` keys.
 */
export function purgeDisallowedPersistedSafRoots(): string[] {
  const current = loadPersistedSafRoots();
  const purgedKeys: string[] = [];
  let changed = false;

  for (const [key, fsUri] of Object.entries(current)) {
    const uriOrigin = fsUri?.uri
      ? classifyAndroidSafUriOrigin(fsUri.uri)
      : 'non-saf';
    const topOrigin = fsUri?.documentTopTreeUri
      ? classifyAndroidSafUriOrigin(fsUri.documentTopTreeUri)
      : 'local';
    if (
      uriOrigin === 'google-drive' ||
      uriOrigin === 'external-cloud' ||
      topOrigin === 'google-drive' ||
      topOrigin === 'external-cloud'
    ) {
      const normKey = normalizeSafVirtualPath(key);
      purgedKeys.push(normKey);
      delete current[key];
      removeRecentLocalProject(normKey);
      changed = true;
    }
  }

  if (changed) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(
          ANDROID_SAF_ROOTS_STORAGE_KEY,
          JSON.stringify(current)
        );
      }
    } catch {
      // ignore storage errors
    }
  }

  return purgedKeys;
}

function extractReadableSubpathFromSafUri(
  rawContentUri: string,
  fallbackFolderName: string
): string {
  const markerMatch = rawContentUri.match(/\/(?:document|tree)\/([^/?#]+)/);
  if (markerMatch && markerMatch[1]) {
    try {
      const docId = decodeURIComponent(markerMatch[1]);
      const colonIdx = docId.indexOf(':');
      if (colonIdx !== -1) {
        const volume = docId.slice(0, colonIdx);
        const rel = docId
          .slice(colonIdx + 1)
          .replace(/\\/g, '/')
          .replace(/^\/+|\/+$/g, '');
        if (volume.toLowerCase() === 'primary') {
          return rel || fallbackFolderName || 'InternalStorage';
        }
        return rel ? `${volume}/${rel}` : volume;
      }
    } catch {
      // fall through to folder name
    }
  }
  return fallbackFolderName.replace(/^[\\/]+|[\\/]+$/g, '') || 'ScrivProject.scriv';
}

function inferScrivMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.scrivx') || lower.endsWith('.xml')) {
    return 'application/xml';
  }
  if (lower.endsWith('.rtf')) {
    return 'application/rtf';
  }
  return 'text/plain';
}

/**
 * Converts Android SAF ExternalStorage Document URIs (e.g.
 * `content://com.android.externalstorage.documents/document/primary%3ADocuments%2FMyBook.scriv%2FMyBook.scrivx`)
 * or `file://` URIs into standard POSIX paths (`/storage/emulated/0/Documents/MyBook.scriv/MyBook.scrivx`),
 * while preserving `saf:///...` virtual SAF tree paths untouched.
 */
export function normalizePickedAndroidPath(picked: string): string {
  const trimmed = picked.trim();
  if (isSafVirtualPath(trimmed)) {
    return normalizeSafVirtualPath(trimmed);
  }

  if (trimmed.startsWith('file://')) {
    try {
      const decoded = decodeURIComponent(trimmed.replace(/^file:\/\//, ''));
      // On Windows file:///C:/... leaves leading /C:/...
      return /^\/[A-Za-z]:\//.test(decoded) ? decoded.slice(1) : decoded;
    } catch {
      return trimmed.replace(/^file:\/\//, '');
    }
  }

  if (trimmed.startsWith('content://com.android.externalstorage.documents/')) {
    const markerMatch = trimmed.match(/\/(?:document|tree)\/([^?#]+)/);
    if (markerMatch && markerMatch[1]) {
      try {
        const docId = decodeURIComponent(markerMatch[1]);
        const colonIdx = docId.indexOf(':');
        if (colonIdx !== -1) {
          const volume = docId.slice(0, colonIdx);
          const relPath = docId.slice(colonIdx + 1).replace(/^\/+/, '');
          if (volume.toLowerCase() === 'primary') {
            return relPath
              ? `/storage/emulated/0/${relPath}`
              : '/storage/emulated/0';
          }
          return relPath ? `/storage/${volume}/${relPath}` : `/storage/${volume}`;
        }
      } catch {
        return trimmed;
      }
    }
  }

  return trimmed;
}

function assertSafeChildSegments(segments: string[]): void {
  for (const rawSeg of segments) {
    if (rawSeg.includes('\0')) {
      throw new Error('보안상 널 바이트가 포함된 파일 경로는 허용되지 않습니다.');
    }
    const parts = rawSeg.split(/[\\/]/).filter((p) => p.length > 0);
    for (const part of parts) {
      if (part === '.' || part === '..') {
        throw new Error(
          `보안상 상위 폴더 탐색('..') 경로 세그먼트는 허용되지 않습니다: "${rawSeg}"`
        );
      }
    }
  }
}

export function joinFsPath(base: string, ...segments: string[]): string {
  assertSafeChildSegments(segments);

  if (isSafVirtualPath(base)) {
    const normBase = normalizeSafVirtualPath(base);
    const cleanedSegments = segments
      .filter((s) => s.length > 0)
      .map((s) => s.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''))
      .filter((s) => s.length > 0);
    if (cleanedSegments.length === 0) return normBase;
    return `${normBase}/${cleanedSegments.join('/')}`;
  }

  const usesBackslash = base.includes('\\') && !base.startsWith('content://');
  const sep = usesBackslash ? '\\' : '/';
  const cleanedBase = base.replace(/[\\/]+$/, '');
  const cleanedSegments = segments
    .filter((s) => s.length > 0)
    .map((s) => s.replace(/^[\\/]+|[\\/]+$/g, ''));
  if (cleanedSegments.length === 0) return cleanedBase;
  return [cleanedBase, ...cleanedSegments].join(sep);
}

export function basenameFsPath(targetPath: string): string {
  if (isSafVirtualPath(targetPath)) {
    const rest = normalizeSafVirtualPath(targetPath).slice(
      ANDROID_SAF_SCHEME.length
    );
    const idx = rest.lastIndexOf('/');
    return idx === -1 ? rest : rest.slice(idx + 1);
  }
  const normalized = targetPath.replace(/[\\/]+$/, '');
  const idx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  return idx === -1 ? normalized : normalized.slice(idx + 1);
}

export function dirnameFsPath(targetPath: string): string {
  if (isSafVirtualPath(targetPath)) {
    const rest = normalizeSafVirtualPath(targetPath).slice(
      ANDROID_SAF_SCHEME.length
    );
    const idx = rest.lastIndexOf('/');
    return idx === -1
      ? ANDROID_SAF_SCHEME.slice(0, -1)
      : `${ANDROID_SAF_SCHEME}${rest.slice(0, idx)}`;
  }
  const normalized = targetPath.replace(/[\\/]+$/, '');
  const idx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  return idx === -1 ? '' : normalized.slice(0, idx);
}

interface CachedSafEntry {
  kind: 'Dir' | 'File';
  uri: FsUri;
  lastModified: string | null;
}

/**
 * Default production Tauri v2 FileSystem & Native Folder Picker Backend:
 * - On Android: Uses `tauri-plugin-android-fs` (`showOpenDirPicker` -> `ACTION_OPEN_DOCUMENT_TREE`
 *   native Android Folder Picker + `persistPickerUriPermission` + full SAF `FsUri` directory I/O).
 * - On Desktop (Windows/macOS/Linux): Uses `@tauri-apps/plugin-dialog` (`open({ directory: true })`)
 *   and `@tauri-apps/plugin-fs` with dynamically authorized `.scriv` project directory scopes.
 */
export class TauriPluginFsBackend implements LocalFsBackend {
  private readonly androidSafOverride?: AndroidSafApiAdapter;
  private readonly safEntryCache = new Map<string, CachedSafEntry>();
  private readonly inflightSafReadDir = new Map<
    string,
    Promise<EntryMetadataWithUri[]>
  >();

  constructor(androidSafOverride?: AndroidSafApiAdapter) {
    this.androidSafOverride = androidSafOverride;
  }

  private readSafDirDeduped(
    saf: AndroidSafApiAdapter,
    dirUri: FsUri
  ): Promise<EntryMetadataWithUri[]> {
    const cacheKey = dirUri.uri;
    const existing = this.inflightSafReadDir.get(cacheKey);
    if (existing) {
      return existing;
    }
    const req = saf.readDir(dirUri).finally(() => {
      this.inflightSafReadDir.delete(cacheKey);
    });
    this.inflightSafReadDir.set(cacheKey, req);
    return req;
  }

  private isAndroidRuntime(): boolean {
    if (this.androidSafOverride) {
      return this.androidSafOverride.isAndroid();
    }
    if (typeof window === 'undefined') return false;
    const win = window as unknown as {
      __TAURI_ANDROID_FS_PLUGIN_INTERNALS__?: { isAndroid?: boolean };
    };
    return Boolean(win.__TAURI_ANDROID_FS_PLUGIN_INTERNALS__?.isAndroid);
  }

  private isDesktopTauriRuntime(): boolean {
    if (this.isAndroidRuntime()) return false;
    return (
      typeof window !== 'undefined' &&
      ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
    );
  }

  private async getAndroidSaf(): Promise<AndroidSafApiAdapter> {
    if (this.androidSafOverride) {
      return this.androidSafOverride;
    }
    const mod = await import('tauri-plugin-android-fs-api');
    return mod;
  }

  private invalidateSafCachePrefix(normSafPath: string): void {
    const prefix = `${normSafPath}/`;
    for (const key of Array.from(this.safEntryCache.keys())) {
      if (key === normSafPath || key.startsWith(prefix)) {
        this.safEntryCache.delete(key);
      }
    }
  }

  private findRegisteredSafRoot(normSafPath: string): {
    rootKey: string;
    rootUri: FsUri;
    relativePath: string;
  } {
    const roots = loadPersistedSafRoots();
    let bestKey: string | null = null;

    for (const key of Object.keys(roots)) {
      const normKey = normalizeSafVirtualPath(key);
      if (
        normSafPath === normKey ||
        normSafPath.startsWith(`${normKey}/`)
      ) {
        if (!bestKey || normKey.length > bestKey.length) {
          bestKey = normKey;
        }
      }
    }

    if (!bestKey) {
      throw new Error(
        `Android 폴더 접근 권한 정보를 찾을 수 없습니다 (${normSafPath}). 폴더 열기 버튼으로 폴더를 다시 선택해 주세요.`
      );
    }

    const registeredUri = roots[bestKey];
    try {
      assertAllowedLocalSafFsUri(registeredUri);
    } catch (err) {
      deletePersistedSafRoot(bestKey);
      removeRecentLocalProject(bestKey);
      this.invalidateSafCachePrefix(bestKey);
      throw err;
    }

    const relativePath =
      normSafPath === bestKey ? '' : normSafPath.slice(bestKey.length + 1);

    return {
      rootKey: bestKey,
      rootUri: registeredUri,
      relativePath,
    };
  }

  private async resolveSafEntry(
    targetPath: string
  ): Promise<CachedSafEntry | null> {
    const normSafPath = normalizeSafVirtualPath(targetPath);
    const cached = this.safEntryCache.get(normSafPath);
    if (cached) {
      return cached;
    }

    const { rootKey, rootUri, relativePath } =
      this.findRegisteredSafRoot(normSafPath);

    if (!relativePath) {
      const rootEntry: CachedSafEntry = {
        kind: 'Dir',
        uri: rootUri,
        lastModified: null,
      };
      this.safEntryCache.set(rootKey, rootEntry);
      return rootEntry;
    }

    const saf = await this.getAndroidSaf();
    const segments = relativePath.split('/').filter(Boolean);
    let currentPath = rootKey;
    let currentDirUri = rootUri;

    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      if (seg === '.' || seg === '..') {
        throw new Error('보안상 SAF 상대 경로 탐색은 허용되지 않습니다.');
      }
      const nextPath = `${currentPath}/${seg}`;
      const stepCached = this.safEntryCache.get(nextPath);

      if (stepCached) {
        if (i < segments.length - 1) {
          if (stepCached.kind !== 'Dir') return null;
          currentPath = nextPath;
          currentDirUri = stepCached.uri;
          continue;
        }
        return stepCached;
      }

      let dirChildren: EntryMetadataWithUri[];
      try {
        dirChildren = await this.readSafDirDeduped(saf, currentDirUri);
      } catch {
        return null;
      }

      for (const child of dirChildren) {
        this.safEntryCache.set(`${currentPath}/${child.name}`, {
          kind: child.type,
          uri: child.uri,
          lastModified: child.lastModified
            ? new Date(child.lastModified).toISOString()
            : null,
        });
      }

      const matched =
        dirChildren.find((c) => c.name === seg) ??
        dirChildren.find((c) => c.name.toLowerCase() === seg.toLowerCase());

      if (!matched) {
        return null;
      }

      const resolved: CachedSafEntry = {
        kind: matched.type,
        uri: matched.uri,
        lastModified: matched.lastModified
          ? new Date(matched.lastModified).toISOString()
          : null,
      };
      this.safEntryCache.set(`${currentPath}/${seg}`, resolved);

      if (i < segments.length - 1) {
        if (resolved.kind !== 'Dir') return null;
        currentPath = `${currentPath}/${matched.name}`;
        currentDirUri = resolved.uri;
      } else {
        return resolved;
      }
    }

    return null;
  }

  async authorizeProjectDirectory(dirPath: string): Promise<string> {
    if (!this.isDesktopTauriRuntime() || isSafVirtualPath(dirPath)) {
      return dirPath;
    }
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const canonical = await invoke<string>(
        'authorize_local_scriv_directory',
        { path: dirPath }
      );
      return canonical || dirPath;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('보안상') || msg.includes('유효한 프로젝트') || msg.includes('scrivx')) {
        throw err;
      }
      return dirPath;
    }
  }

  async pickDirectory(
    title = '기기 내 .scriv 프로젝트 폴더 선택'
  ): Promise<string | null> {
    if (this.isAndroidRuntime()) {
      const saf = await this.getAndroidSaf();
      try {
        const pickedUri = await saf.showOpenDirPicker(
          ANDROID_LOCAL_DIR_PICKER_OPTIONS
        );
        if (!pickedUri) return null;

        // Hard-block Google Drive and external cloud virtual providers even if an OEM picker ignores `localOnly: true`
        assertAllowedLocalSafFsUri(pickedUri);

        await saf.persistPickerUriPermission(pickedUri).catch(() => {
          // Non-fatal if a third-party provider does not support persistable grants;
          // session grant remains valid until process exit.
        });

        const folderName = await saf
          .getName(pickedUri)
          .catch(() => 'ScrivProject.scriv');
        const readableSubpath = extractReadableSubpathFromSafUri(
          pickedUri.uri,
          folderName
        );
        const virtualRoot = normalizeSafVirtualPath(
          `${ANDROID_SAF_SCHEME}${readableSubpath}`
        );

        savePersistedSafRoot(virtualRoot, pickedUri);
        this.invalidateSafCachePrefix(virtualRoot);
        this.safEntryCache.set(virtualRoot, {
          kind: 'Dir',
          uri: pickedUri,
          lastModified: new Date().toISOString(),
        });

        return virtualRoot;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/cancelled|canceled/i.test(msg)) {
          return null;
        }
        throw err;
      }
    }

    const { open } = await import('@tauri-apps/plugin-dialog');
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        recursive: true,
        title,
      });
      if (!selected) return null;
      const raw = Array.isArray(selected) ? selected[0] ?? null : selected;
      if (!raw) return null;
      assertAllowedLocalAndroidPathOrUri(raw);
      return normalizePickedAndroidPath(raw);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/cancelled|canceled/i.test(msg)) {
        return null;
      }
      throw err;
    }
  }

  async readDir(dirPath: string): Promise<LocalDirEntry[]> {
    if (isSafVirtualPath(dirPath)) {
      const normPath = normalizeSafVirtualPath(dirPath);
      const saf = await this.getAndroidSaf();
      const target = await this.resolveSafEntry(normPath);
      if (!target || target.kind !== 'Dir') {
        throw new Error(`폴더를 읽을 수 없습니다: ${dirPath}`);
      }
      const entries = await this.readSafDirDeduped(saf, target.uri);
      for (const e of entries) {
        this.safEntryCache.set(`${normPath}/${e.name}`, {
          kind: e.type,
          uri: e.uri,
          lastModified: e.lastModified
            ? new Date(e.lastModified).toISOString()
            : null,
        });
      }
      return entries.map((e) => ({
        name: e.name,
        isDirectory: e.type === 'Dir',
        isFile: e.type === 'File',
      }));
    }

    const { readDir } = await import('@tauri-apps/plugin-fs');
    const entries = await readDir(dirPath);
    return entries.map((e) => ({
      name: e.name,
      isDirectory: Boolean(e.isDirectory),
      isFile: Boolean(e.isFile),
    }));
  }

  async readTextFile(filePath: string): Promise<string> {
    if (isSafVirtualPath(filePath)) {
      const saf = await this.getAndroidSaf();
      const target = await this.resolveSafEntry(filePath);
      if (!target || target.kind !== 'File') {
        throw new Error(`로컬 파일을 찾을 수 없습니다: ${filePath}`);
      }
      return saf.readTextFile(target.uri);
    }

    const { readTextFile } = await import('@tauri-apps/plugin-fs');
    return readTextFile(filePath);
  }

  async writeTextFile(filePath: string, content: string): Promise<void> {
    if (isSafVirtualPath(filePath)) {
      const normFile = normalizeSafVirtualPath(filePath);
      const saf = await this.getAndroidSaf();
      const existing = await this.resolveSafEntry(normFile);

      if (existing && existing.kind === 'File') {
        await saf.writeTextFile(existing.uri, content);
        this.safEntryCache.set(normFile, {
          ...existing,
          lastModified: new Date().toISOString(),
        });
        return;
      }

      const { rootUri, relativePath } = this.findRegisteredSafRoot(normFile);
      if (!relativePath) {
        throw new Error(`유효하지 않은 파일 경로입니다: ${filePath}`);
      }

      const lastSlash = relativePath.lastIndexOf('/');
      const relParentDir =
        lastSlash === -1 ? '' : relativePath.slice(0, lastSlash);
      const fileName =
        lastSlash === -1 ? relativePath : relativePath.slice(lastSlash + 1);

      const parentDirUri = relParentDir
        ? await saf.createDir(rootUri, relParentDir)
        : rootUri;

      const createdFileUri = await saf.createNewFile(
        parentDirUri,
        fileName,
        inferScrivMimeType(fileName)
      );
      await saf.writeTextFile(createdFileUri, content);

      const parentNorm = dirnameFsPath(normFile);
      this.invalidateSafCachePrefix(parentNorm);
      this.safEntryCache.set(normFile, {
        kind: 'File',
        uri: createdFileUri,
        lastModified: new Date().toISOString(),
      });
      return;
    }

    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    await writeTextFile(filePath, content);
  }

  async mkdir(dirPath: string, recursive = true): Promise<void> {
    if (isSafVirtualPath(dirPath)) {
      const normDir = normalizeSafVirtualPath(dirPath);
      const { rootUri, relativePath } = this.findRegisteredSafRoot(normDir);
      if (!relativePath) return;

      const saf = await this.getAndroidSaf();
      const createdUri = await saf.createDir(rootUri, relativePath);
      this.safEntryCache.set(normDir, {
        kind: 'Dir',
        uri: createdUri,
        lastModified: new Date().toISOString(),
      });
      return;
    }

    const { mkdir } = await import('@tauri-apps/plugin-fs');
    await mkdir(dirPath, { recursive });
  }

  async remove(targetPath: string, recursive = false): Promise<void> {
    if (isSafVirtualPath(targetPath)) {
      const normTarget = normalizeSafVirtualPath(targetPath);
      const saf = await this.getAndroidSaf();
      const existing = await this.resolveSafEntry(normTarget);
      if (!existing) return;

      if (existing.kind === 'File') {
        await saf.removeFile(existing.uri);
      } else if (recursive || !saf.removeEmptyDir) {
        await saf.removeDirAll(existing.uri);
      } else {
        await saf.removeEmptyDir(existing.uri);
      }
      this.invalidateSafCachePrefix(normTarget);
      return;
    }

    const { remove } = await import('@tauri-apps/plugin-fs');
    await remove(targetPath, { recursive });
  }

  async exists(targetPath: string): Promise<boolean> {
    if (isSafVirtualPath(targetPath)) {
      try {
        const entry = await this.resolveSafEntry(targetPath);
        return entry !== null;
      } catch (err) {
        if (err instanceof DisallowedNonLocalUriError) {
          throw err;
        }
        return false;
      }
    }

    const { exists } = await import('@tauri-apps/plugin-fs');
    return exists(targetPath);
  }

  async stat(targetPath: string): Promise<LocalFileStat> {
    if (isSafVirtualPath(targetPath)) {
      const saf = await this.getAndroidSaf();
      const entry = await this.resolveSafEntry(targetPath);
      if (!entry) {
        throw new Error(`경로 정보를 읽을 수 없습니다: ${targetPath}`);
      }
      if (entry.lastModified) {
        return {
          mtime: entry.lastModified,
          isDirectory: entry.kind === 'Dir',
        };
      }
      const meta = await saf.getMetadata(entry.uri);
      const mtime = meta.lastModified
        ? new Date(meta.lastModified).toISOString()
        : null;
      return {
        mtime,
        isDirectory: meta.type === 'Dir',
      };
    }

    const { stat } = await import('@tauri-apps/plugin-fs');
    const info = await stat(targetPath);
    return {
      mtime: info.mtime ? new Date(info.mtime).toISOString() : null,
      isDirectory: Boolean(info.isDirectory),
    };
  }
}

/**
 * In-memory virtual disk backend for automated unit/integration tests and non-Tauri browser preview.
 */
export class InMemoryLocalFsBackend implements LocalFsBackend {
  private files = new Map<string, { content: string; mtime: string }>();
  private dirs = new Set<string>();
  private nextPickPath: string | null = null;
  private clockCounter = 0;

  private norm(p: string): string {
    return p.replace(/\\/g, '/').replace(/\/+$/, '');
  }

  private nextIso(): string {
    this.clockCounter += 1;
    return new Date(Date.now() + this.clockCounter * 1000).toISOString();
  }

  public setNextPickedDirectory(dirPath: string | null): void {
    this.nextPickPath = dirPath;
  }

  public seedProject(
    projectRoot: string,
    scrivxFileName: string,
    scrivxXml: string,
    rawFiles: Record<string, RawScrivenerDocFiles>
  ): void {
    const root = this.norm(projectRoot);
    this.ensureAncestors(root);
    this.dirs.add(root);
    this.dirs.add(`${root}/Files`);
    this.dirs.add(`${root}/Files/Data`);

    const now = this.nextIso();
    this.files.set(`${root}/${scrivxFileName}`, {
      content: scrivxXml,
      mtime: now,
    });

    for (const [uuid, doc] of Object.entries(rawFiles)) {
      const uDir = `${root}/Files/Data/${uuid.toUpperCase()}`;
      this.dirs.add(uDir);
      if (doc.contentRtf) {
        this.files.set(`${uDir}/content.rtf`, {
          content: doc.contentRtf,
          mtime: now,
        });
      }
      if (doc.synopsisTxt) {
        this.files.set(`${uDir}/synopsis.txt`, {
          content: doc.synopsisTxt,
          mtime: now,
        });
      }
      if (doc.notesRtf) {
        this.files.set(`${uDir}/notes.rtf`, {
          content: doc.notesRtf,
          mtime: now,
        });
      }
    }
  }

  private ensureAncestors(normDir: string): void {
    const hasLeadingSlash = normDir.startsWith('/');
    const parts = normDir.split('/');
    let cur = '';
    for (const part of parts) {
      if (!part && cur === '') {
        cur = '';
        continue;
      }
      cur = cur ? `${cur}/${part}` : hasLeadingSlash ? `/${part}` : part;
      this.dirs.add(cur);
    }
  }

  async pickDirectory(): Promise<string | null> {
    return this.nextPickPath;
  }

  async readDir(dirPath: string): Promise<LocalDirEntry[]> {
    const prefix = `${this.norm(dirPath)}/`;
    const names = new Map<string, LocalDirEntry>();

    for (const d of this.dirs) {
      if (d.startsWith(prefix)) {
        const rest = d.slice(prefix.length);
        if (rest && !rest.includes('/')) {
          names.set(rest, { name: rest, isDirectory: true, isFile: false });
        }
      }
    }

    for (const f of this.files.keys()) {
      if (f.startsWith(prefix)) {
        const rest = f.slice(prefix.length);
        if (rest && !rest.includes('/')) {
          names.set(rest, { name: rest, isDirectory: false, isFile: true });
        }
      }
    }

    return Array.from(names.values());
  }

  async readTextFile(filePath: string): Promise<string> {
    const entry = this.files.get(this.norm(filePath));
    if (!entry) {
      throw new Error(`로컬 파일을 찾을 수 없습니다: ${filePath}`);
    }
    return entry.content;
  }

  async writeTextFile(filePath: string, content: string): Promise<void> {
    const normFile = this.norm(filePath);
    const parent = dirnameFsPath(normFile);
    if (parent) this.ensureAncestors(parent);
    this.files.set(normFile, {
      content,
      mtime: this.nextIso(),
    });
  }

  async mkdir(dirPath: string): Promise<void> {
    this.ensureAncestors(this.norm(dirPath));
  }

  async remove(targetPath: string, recursive = false): Promise<void> {
    const normTarget = this.norm(targetPath);
    this.files.delete(normTarget);
    this.dirs.delete(normTarget);
    if (recursive) {
      const prefix = `${normTarget}/`;
      for (const f of Array.from(this.files.keys())) {
        if (f.startsWith(prefix)) this.files.delete(f);
      }
      for (const d of Array.from(this.dirs)) {
        if (d.startsWith(prefix)) this.dirs.delete(d);
      }
    }
  }

  async exists(targetPath: string): Promise<boolean> {
    const normTarget = this.norm(targetPath);
    return this.files.has(normTarget) || this.dirs.has(normTarget);
  }

  async stat(targetPath: string): Promise<LocalFileStat> {
    const normTarget = this.norm(targetPath);
    const file = this.files.get(normTarget);
    if (file) {
      return { mtime: file.mtime, isDirectory: false };
    }
    if (this.dirs.has(normTarget)) {
      return { mtime: new Date().toISOString(), isDirectory: true };
    }
    throw new Error(`경로 정보를 읽을 수 없습니다: ${targetPath}`);
  }
}

/**
 * Step 7 Section 2.2 & Section 4: `LocalFileSystemStorageProvider`
 * Directly reads & writes `.scriv` folders on Android internal storage (SAF Tree Picker)
 * and Windows local disks via `tauri-plugin-android-fs` + `@tauri-apps/plugin-fs` + `@tauri-apps/plugin-dialog`.
 */
export class LocalFileSystemStorageProvider implements StorageProvider {
  public readonly kind = 'local' as const;
  private readonly backend: LocalFsBackend;

  constructor(backend?: LocalFsBackend) {
    this.backend = backend ?? new TauriPluginFsBackend();
  }

  public getBackend(): LocalFsBackend {
    return this.backend;
  }

  /**
   * Opens the native folder picker (`showOpenDirPicker` on Android SAF, `open({ directory: true })` on Desktop),
   * resolves `.scriv` root, steps into a single `.scriv` child directory if a parent folder was picked,
   * or initializes a clean Scrivener 3 `.scriv` structure when an empty folder is chosen.
   */
  public async pickAndValidateProjectFolder(): Promise<{
    projectRoot: string;
    projectName: string;
    scrivxFileName: string;
  } | null> {
    const selectedPath = await this.backend.pickDirectory();
    if (!selectedPath) return null;

    return this.validateProjectFolder(selectedPath);
  }

  public async validateProjectFolder(selectedPath: string): Promise<{
    projectRoot: string;
    projectName: string;
    scrivxFileName: string;
  }> {
    assertAllowedLocalAndroidPathOrUri(selectedPath);

    let projectRoot = normalizePickedAndroidPath(selectedPath);
    if (!isSafVirtualPath(projectRoot)) {
      projectRoot = projectRoot.replace(/[\\/]+$/, '');
    }

    if (projectRoot.toLowerCase().endsWith('.scrivx')) {
      projectRoot = dirnameFsPath(projectRoot);
    }

    if (this.backend.authorizeProjectDirectory) {
      projectRoot = await this.backend.authorizeProjectDirectory(projectRoot);
    }

    const exists = await this.backend.exists(projectRoot);
    if (!exists) {
      throw new Error(`선택한 로컬 폴더에 접근할 수 없습니다: ${projectRoot}`);
    }

    let entries = await this.backend.readDir(projectRoot);
    let scrivxEntry = entries.find(
      (e) => e.isFile && e.name.toLowerCase().endsWith('.scrivx')
    );

    // Smart Subfolder Resolution: if user picked a parent folder containing a single .scriv directory
    // (or a single child directory that holds .scrivx), automatically step into it.
    if (!scrivxEntry) {
      const scrivDirs = entries.filter(
        (e) => e.isDirectory && e.name.toLowerCase().endsWith('.scriv')
      );
      const allDirs = entries.filter((e) => e.isDirectory);
      const candidateSubdir =
        scrivDirs.length === 1
          ? scrivDirs[0]
          : allDirs.length === 1 && entries.length === 1
            ? allDirs[0]
            : null;

      if (candidateSubdir) {
        const subRoot = joinFsPath(projectRoot, candidateSubdir.name);
        const subEntries = await this.backend
          .readDir(subRoot)
          .catch(() => [] as LocalDirEntry[]);
        const subScrivx = subEntries.find(
          (e) => e.isFile && e.name.toLowerCase().endsWith('.scrivx')
        );
        if (subScrivx) {
          projectRoot = subRoot;
          entries = subEntries;
          scrivxEntry = subScrivx;
        }
      }
    }

    // Empty Folder Initialization: if user created/selected a completely empty folder,
    // automatically initialize a clean Scrivener 3 (.scrivx + Files/Data) project inside it!
    if (!scrivxEntry && entries.length === 0) {
      const rawFolderName = basenameFsPath(projectRoot) || 'NewProject.scriv';
      const baseTitle =
        rawFolderName.replace(/\.scriv$/i, '').trim() || 'NewProject';
      const initScrivxName = `${baseTitle}.scrivx`;

      await this.backend.mkdir(joinFsPath(projectRoot, 'Files', 'Data'), true);
      await this.backend.writeTextFile(
        joinFsPath(projectRoot, initScrivxName),
        EMPTY_SCRIVX_XML
      );

      return {
        projectRoot,
        projectName: rawFolderName.toLowerCase().endsWith('.scriv')
          ? rawFolderName
          : `${baseTitle}.scriv`,
        scrivxFileName: initScrivxName,
      };
    }

    if (!scrivxEntry) {
      throw new Error(
        '선택한 폴더 내부에 유효한 프로젝트(.scrivx) 파일이 존재하지 않습니다. (.scriv 프로젝트 폴더 또는 비어 있는 새 폴더를 선택해 주세요.)'
      );
    }

    const folderName = basenameFsPath(projectRoot);
    const projectName = folderName.toLowerCase().endsWith('.scriv')
      ? folderName
      : scrivxEntry.name.replace(/\.scrivx$/i, '.scriv');

    return {
      projectRoot,
      projectName,
      scrivxFileName: scrivxEntry.name,
    };
  }

  async listProjects(): Promise<StorageProjectSummary[]> {
    const recents = loadRecentLocalProjects();
    if (recents.length > 0) {
      return recents.map((r) => ({
        id: r.path,
        name: r.name,
        root: r.path,
        modifiedTime: r.lastOpenedAt,
        kind: 'local',
      }));
    }

    const picked = await this.pickAndValidateProjectFolder();
    if (!picked) return [];

    return [
      {
        id: picked.projectRoot,
        name: picked.projectName,
        root: picked.projectRoot,
        modifiedTime: new Date().toISOString(),
        kind: 'local',
      },
    ];
  }

  private async findScrivxFileName(projectRoot: string): Promise<string> {
    const entries = await this.backend.readDir(projectRoot);
    const found = entries.find(
      (e) => e.isFile && e.name.toLowerCase().endsWith('.scrivx')
    );
    if (!found) {
      throw new Error(
        `로컬 프로젝트(${projectRoot})에서 .scrivx 설계도 파일을 찾을 수 없습니다.`
      );
    }
    return found.name;
  }

  async readScrivx(projectRoot: string): Promise<{
    xmlContent: string;
    fileName: string;
    modifiedTime?: string;
  }> {
    const fileName = await this.findScrivxFileName(projectRoot);
    const fullPath = joinFsPath(projectRoot, fileName);
    const [xmlContent, info] = await Promise.all([
      this.backend.readTextFile(fullPath),
      this.backend.stat(fullPath).catch(() => ({ mtime: null, isDirectory: false })),
    ]);

    return {
      xmlContent,
      fileName,
      modifiedTime: info.mtime ?? undefined,
    };
  }

  /**
   * Step 7 Section 4.3: Overwrites local `.scrivx` and automatically creates a rolling backup
   * inside `<projectRoot>/_backup_scrivx/프로젝트명_backup_YYYYMMDD_HHMMSS.scrivx` (retaining latest 5).
   */
  async writeScrivx(
    projectRoot: string,
    xmlContent: string,
    options?: { createBackup?: boolean }
  ): Promise<{ modifiedTime?: string; backupFileName?: string | null }> {
    const entries = await this.backend.readDir(projectRoot);
    const existingScrivx = entries.find(
      (e) => e.isFile && e.name.toLowerCase().endsWith('.scrivx')
    );
    const folderBase = basenameFsPath(projectRoot).replace(/\.scriv$/i, '');
    const scrivxFileName = existingScrivx?.name ?? `${folderBase || 'Project'}.scrivx`;
    const scrivxFullPath = joinFsPath(projectRoot, scrivxFileName);

    let backupFileName: string | null = null;

    if (options?.createBackup !== false && existingScrivx) {
      const currentXml = await this.backend
        .readTextFile(scrivxFullPath)
        .catch(() => null);

      if (currentXml !== null) {
        const backupDir = joinFsPath(projectRoot, '_backup_scrivx');
        await this.backend.mkdir(backupDir, true);

        const baseProjectTitle = scrivxFileName.replace(/\.scrivx$/i, '');
        const baseCandidate = `${baseProjectTitle}_backup_${formatBackupTimestamp(new Date())}`;

        const backupEntries = await this.backend
          .readDir(backupDir)
          .catch(() => [] as LocalDirEntry[]);
        const existingNames = new Set(backupEntries.map((b) => b.name));

        let candidateName = `${baseCandidate}.scrivx`;
        let seq = 2;
        while (existingNames.has(candidateName)) {
          candidateName = `${baseCandidate}_${seq}.scrivx`;
          seq += 1;
        }

        await this.backend.writeTextFile(
          joinFsPath(backupDir, candidateName),
          currentXml
        );
        backupFileName = candidateName;

        // Prune older backups so only the latest 5 remain
        const updatedBackups = (await this.backend.readDir(backupDir))
          .filter((b) => b.isFile && b.name.toLowerCase().endsWith('.scrivx'))
          .sort((a, b) => b.name.localeCompare(a.name));

        if (updatedBackups.length > MAX_LOCAL_SCRIVX_BACKUPS) {
          const stale = updatedBackups.slice(MAX_LOCAL_SCRIVX_BACKUPS);
          await Promise.all(
            stale.map((item) =>
              this.backend.remove(joinFsPath(backupDir, item.name), false)
            )
          );
        }
      }
    }

    await this.backend.writeTextFile(scrivxFullPath, xmlContent);
    const stat = await this.backend
      .stat(scrivxFullPath)
      .catch(() => ({ mtime: new Date().toISOString(), isDirectory: false }));

    return {
      modifiedTime: stat.mtime ?? new Date().toISOString(),
      backupFileName,
    };
  }

  async readDoc(
    projectRoot: string,
    uuid: string
  ): Promise<RawScrivenerDocFiles> {
    const safeUuid = assertSafeScrivenerUuid(uuid);
    const uuidDir = joinFsPath(
      projectRoot,
      'Files',
      'Data',
      safeUuid
    );
    const dirExists = await this.backend.exists(uuidDir);
    if (!dirExists) {
      return { contentRtf: '', synopsisTxt: '', notesRtf: '' };
    }

    const dirEntries = await this.backend.readDir(uuidDir).catch(() => null);
    const findFileEntryName = (expectedName: string): string | null => {
      if (!dirEntries) return expectedName;
      const lower = expectedName.toLowerCase();
      const matched = dirEntries.find(
        (entry) => entry.isFile && entry.name.toLowerCase() === lower
      );
      return matched ? matched.name : null;
    };

    const readOptional = async (expectedName: string): Promise<string> => {
      const actualName = findFileEntryName(expectedName);
      if (!actualName) return '';
      const target = joinFsPath(uuidDir, actualName);
      if (!dirEntries && !(await this.backend.exists(target))) return '';
      return this.backend.readTextFile(target).catch(() => '');
    };

    const [contentRtf, synopsisTxt, notesRtf] = await Promise.all([
      readOptional('content.rtf'),
      readOptional('synopsis.txt'),
      readOptional('notes.rtf'),
    ]);

    return { contentRtf, synopsisTxt, notesRtf };
  }

  async writeDoc(
    projectRoot: string,
    uuid: string,
    data: Partial<RawScrivenerDocFiles>
  ): Promise<{ modifiedTime?: string }> {
    const safeUuid = assertSafeScrivenerUuid(uuid);
    const uuidDir = joinFsPath(
      projectRoot,
      'Files',
      'Data',
      safeUuid
    );
    await this.backend.mkdir(uuidDir, true);

    const writes: Promise<void>[] = [];
    if (data.contentRtf !== undefined) {
      writes.push(
        this.backend.writeTextFile(
          joinFsPath(uuidDir, 'content.rtf'),
          data.contentRtf
        )
      );
    }
    if (data.synopsisTxt !== undefined) {
      writes.push(
        this.backend.writeTextFile(
          joinFsPath(uuidDir, 'synopsis.txt'),
          data.synopsisTxt
        )
      );
    }
    if (data.notesRtf !== undefined) {
      writes.push(
        this.backend.writeTextFile(
          joinFsPath(uuidDir, 'notes.rtf'),
          data.notesRtf
        )
      );
    }

    await Promise.all(writes);
    return { modifiedTime: new Date().toISOString() };
  }

  async deleteDoc(projectRoot: string, uuid: string): Promise<void> {
    const safeUuid = assertSafeScrivenerUuid(uuid);
    const uuidDir = joinFsPath(
      projectRoot,
      'Files',
      'Data',
      safeUuid
    );
    if (await this.backend.exists(uuidDir)) {
      await this.backend.remove(uuidDir, true);
    }
  }
}

function collectBinderUuids(items: BinderItem[]): string[] {
  const result: string[] = [];
  const walk = (nodes: BinderItem[]) => {
    for (const n of nodes) {
      result.push(assertSafeScrivenerUuid(n.uuid));
      if (n.children.length > 0) walk(n.children);
    }
  };
  walk(items);
  return result;
}

/**
 * Loads an entire local `.scriv` project directory using `LocalFileSystemStorageProvider`.
 */
export async function openLocalScrivProjectBundle(
  provider: LocalFileSystemStorageProvider,
  projectRoot: string
): Promise<{
  projectRoot: string;
  projectName: string;
  scrivxFileName: string;
  rawScrivxXml: string;
  rawFiles: Record<string, RawScrivenerDocFiles>;
  binder: BinderItem[];
  documents: Record<string, DocumentData>;
}> {
  const validated = await provider.validateProjectFolder(projectRoot);
  const scrivx = await provider.readScrivx(validated.projectRoot);
  const binder = parseScrivx(scrivx.xmlContent);
  const allUuids = collectBinderUuids(binder);

  const rawFiles: Record<string, RawScrivenerDocFiles> = {};
  const documents: Record<string, DocumentData> = {};

  if (allUuids.length > 0) {
    // Pre-warm `Files` and `Files/Data` once so SAF caches all UUID directory URIs in a single pass
    await provider
      .getBackend()
      .readDir(joinFsPath(validated.projectRoot, 'Files', 'Data'))
      .catch(() => []);

    for (let i = 0; i < allUuids.length; i += LOCAL_DOC_READ_CONCURRENCY) {
      const batch = allUuids.slice(i, i + LOCAL_DOC_READ_CONCURRENCY);
      await Promise.all(
        batch.map(async (uuid) => {
          const raw = await provider.readDoc(validated.projectRoot, uuid);
          rawFiles[uuid] = raw;
          const decodedContent = raw.contentRtf
            ? decodeRtf(raw.contentRtf)
            : { text: '', formats: [] };
          documents[uuid] = {
            uuid,
            content: decodedContent.text,
            contentFormats: decodedContent.formats,
            synopsis: raw.synopsisTxt ?? '',
            notes: raw.notesRtf ? decodeRtfToPlainText(raw.notesRtf) : '',
          };
        })
      );
    }
  }

  return {
    projectRoot: validated.projectRoot,
    projectName: validated.projectName,
    scrivxFileName: scrivx.fileName,
    rawScrivxXml: scrivx.xmlContent,
    rawFiles,
    binder,
    documents,
  };
}
