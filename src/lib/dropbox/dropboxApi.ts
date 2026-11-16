import {
  BinderItem,
  DocumentData,
  DropboxDocFileEntry,
  DropboxProjectMapping,
  DropboxScrivFolderSummary,
  SyncItemRecord,
} from '../../types/scrivener';
import {
  EMPTY_SCRIVX_XML,
  RawScrivenerDocFiles,
} from '../../data/mockScrivenerProject';
import {
  assertSafeScrivenerUuid,
  decodeRtf,
  decodeRtfToPlainText,
  encodePlainTextToRtf,
  isValidScrivenerUuid,
  parseScrivx,
} from '../scrivener';
import { sanitizeUpstreamApiError } from '../security/credentialVault';
import { resolvePlatformFetch } from '../drive/googleAuth';
import {
  formatBackupTimestamp,
  MAX_SCRIVX_BACKUPS,
  SCRIVX_BACKUP_FOLDER_NAME,
} from '../drive/googleDriveApi';

export const DROPBOX_LIST_FOLDER_URL =
  'https://api.dropboxapi.com/2/files/list_folder';
export const DROPBOX_LIST_FOLDER_CONTINUE_URL =
  'https://api.dropboxapi.com/2/files/list_folder/continue';
export const DROPBOX_SEARCH_V2_URL =
  'https://api.dropboxapi.com/2/files/search_v2';
export const DROPBOX_GET_METADATA_URL =
  'https://api.dropboxapi.com/2/files/get_metadata';
export const DROPBOX_DOWNLOAD_URL =
  'https://content.dropboxapi.com/2/files/download';
export const DROPBOX_UPLOAD_URL =
  'https://content.dropboxapi.com/2/files/upload';
export const DROPBOX_COPY_V2_URL =
  'https://api.dropboxapi.com/2/files/copy_v2';
export const DROPBOX_DELETE_V2_URL =
  'https://api.dropboxapi.com/2/files/delete_v2';
export const DROPBOX_CREATE_FOLDER_V2_URL =
  'https://api.dropboxapi.com/2/files/create_folder_v2';

export interface DropboxMetadataEntry {
  '.tag': 'file' | 'folder' | 'deleted';
  id?: string;
  name: string;
  path_lower?: string;
  path_display?: string;
  client_modified?: string;
  server_modified?: string;
  rev?: string;
  size?: number;
}

interface DropboxListFolderResponse {
  entries: DropboxMetadataEntry[];
  cursor: string;
  has_more: boolean;
}

export interface DropboxApiClientOptions {
  getAccessToken: () => Promise<string>;
  fetchImpl?: typeof fetch;
}

/**
 * Encodes an object as ASCII-safe JSON for the `Dropbox-API-Arg` HTTP header.
 * Dropbox HTTP Content endpoints reject raw UTF-8 characters (`>= 0x7f`, such as Korean filenames)
 * unless escaped as `\uXXXX`.
 */
export function encodeDropboxApiArgHeader(arg: unknown): string {
  return JSON.stringify(arg).replace(
    /[\u007f-\uffff]/g,
    (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0')
  );
}

/**
 * Extracts and parses the `dropbox-api-result` JSON response header returned by
 * `https://content.dropboxapi.com/2/files/download`.
 */
export function parseDropboxApiResultHeader(
  headers: Headers
): DropboxMetadataEntry | null {
  const raw =
    headers.get('dropbox-api-result') ?? headers.get('Dropbox-API-Result');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DropboxMetadataEntry;
  } catch {
    return null;
  }
}

function assertNoTraversalSegments(normalizedPath: string): void {
  if (!normalizedPath) return;
  const parts = normalizedPath.split('/').filter(Boolean);
  for (const seg of parts) {
    if (seg === '.' || seg === '..' || /[\u0000-\u001F]/.test(seg)) {
      throw new Error(
        `보안상 허용되지 않는 Dropbox 경로 세그먼트가 감지되었습니다: "${seg}"`
      );
    }
  }
}

/**
 * Normalizes a Dropbox path for `files/list_folder` where root MUST be `""` (empty string)
 * and non-root paths start with `/` without a trailing slash.
 */
export function normalizeDropboxListFolderPath(path: string): string {
  const trimmed = path.trim().replace(/\\/g, '/');
  if (!trimmed || trimmed === '/') {
    return '';
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const normalized = withLeading.replace(/\/+$/, '');
  assertNoTraversalSegments(normalized);
  return normalized;
}

/**
 * Normalizes a Dropbox file/folder path so it starts with `/` and has no trailing slash.
 */
export function normalizeDropboxItemPath(path: string): string {
  const normalized = normalizeDropboxListFolderPath(path);
  return normalized || '/';
}

export function joinDropboxPath(...segments: string[]): string {
  const cleaned = segments
    .map((seg) => seg.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''))
    .filter((seg) => seg.length > 0);
  const joined = cleaned.length === 0 ? '' : `/${cleaned.join('/')}`;
  assertNoTraversalSegments(joined);
  return joined;
}

function isDropboxPathNotFoundError(status: number, bodyText: string): boolean {
  if (status !== 409) return false;
  return (
    bodyText.includes('not_found') || bodyText.includes('path_lookup/not_found')
  );
}

/**
 * Step 8 Section 3: Dropbox HTTP API v2 Client (Path-based direct control)
 */
export class DropboxApiClient {
  private readonly getAccessToken: () => Promise<string>;
  private readonly customFetchImpl?: typeof fetch;

  constructor(options: DropboxApiClientOptions) {
    this.getAccessToken = options.getAccessToken;
    this.customFetchImpl = options.fetchImpl;
  }

  private async rpcPost<T>(
    url: string,
    payload: unknown
  ): Promise<{ status: number; ok: boolean; text: string; json: () => T }> {
    const token = await this.getAccessToken();
    const effectiveFetch = await resolvePlatformFetch(this.customFetchImpl);

    const res = await effectiveFetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const text = await res.text();
    return {
      status: res.status,
      ok: res.ok,
      text,
      json: () => JSON.parse(text) as T,
    };
  }

  /**
   * Lists entries inside a Dropbox folder (`https://api.dropboxapi.com/2/files/list_folder`),
   * automatically following pagination via `list_folder/continue`.
   */
  async listFolder(
    folderPath: string,
    options?: { recursive?: boolean; maxPages?: number }
  ): Promise<DropboxMetadataEntry[]> {
    const normalizedPath = normalizeDropboxListFolderPath(folderPath);
    const recursive = Boolean(options?.recursive);
    const maxPages = options?.maxPages ?? 10;

    const first = await this.rpcPost<DropboxListFolderResponse>(
      DROPBOX_LIST_FOLDER_URL,
      {
        path: normalizedPath,
        recursive,
        include_deleted: false,
        include_non_downloadable_files: false,
      }
    );

    if (!first.ok) {
      if (isDropboxPathNotFoundError(first.status, first.text)) {
        return [];
      }
      throw new Error(
        sanitizeUpstreamApiError(
          first.status,
          first.text,
          'Dropbox 폴더 목록 조회 실패'
        )
      );
    }

    let page = first.json();
    const allEntries: DropboxMetadataEntry[] = [...(page.entries ?? [])];
    let pageCount = 1;

    while (page.has_more && page.cursor && pageCount < maxPages) {
      const next = await this.rpcPost<DropboxListFolderResponse>(
        DROPBOX_LIST_FOLDER_CONTINUE_URL,
        { cursor: page.cursor }
      );
      if (!next.ok) {
        throw new Error(
          sanitizeUpstreamApiError(
            next.status,
            next.text,
            'Dropbox 폴더 페이지 조회 실패'
          )
        );
      }
      page = next.json();
      allEntries.push(...(page.entries ?? []));
      pageCount += 1;
    }

    return allEntries;
  }

  /**
   * Step 8 Section 3.1: Discovers `.scriv` project directories across Dropbox
   * using `https://api.dropboxapi.com/2/files/list_folder` (recursive).
   */
  async listScrivProjects(): Promise<DropboxScrivFolderSummary[]> {
    const entries = await this.listFolder('', { recursive: true, maxPages: 8 });

    // Map latest `.scrivx` server_modified timestamps to their parent `.scriv` folder path
    const scrivxModifiedByParentLower = new Map<string, string>();
    for (const entry of entries) {
      if (
        entry['.tag'] === 'file' &&
        entry.name.toLowerCase().endsWith('.scrivx') &&
        entry.path_lower &&
        entry.server_modified
      ) {
        const lastSlash = entry.path_lower.lastIndexOf('/');
        if (lastSlash > 0) {
          const parentLower = entry.path_lower.slice(0, lastSlash);
          scrivxModifiedByParentLower.set(parentLower, entry.server_modified);
        }
      }
    }

    const fallbackIso = new Date(0).toISOString();
    const projects: DropboxScrivFolderSummary[] = [];

    for (const entry of entries) {
      if (entry['.tag'] !== 'folder') continue;
      if (!entry.name.toLowerCase().endsWith('.scriv')) continue;
      const pathDisplay =
        entry.path_display || entry.path_lower || `/${entry.name}`;
      const pathLower = entry.path_lower || pathDisplay.toLowerCase();
      if (pathLower.includes(`/${SCRIVX_BACKUP_FOLDER_NAME.toLowerCase()}/`)) {
        continue;
      }

      projects.push({
        id: entry.id || pathLower,
        name: entry.name,
        pathLower,
        pathDisplay,
        modifiedTime:
          scrivxModifiedByParentLower.get(pathLower) ?? fallbackIso,
      });
    }

    projects.sort((a, b) => {
      const timeDiff =
        Date.parse(b.modifiedTime || '') - Date.parse(a.modifiedTime || '');
      if (Number.isFinite(timeDiff) && timeDiff !== 0) {
        return timeDiff;
      }
      return a.name.localeCompare(b.name, 'ko');
    });

    return projects;
  }

  /**
   * Lists direct child folders inside `parentPath` for interactive Dropbox folder browsing.
   */
  async listDropboxFolders(
    parentPath: string = ''
  ): Promise<DropboxMetadataEntry[]> {
    const entries = await this.listFolder(parentPath, { recursive: false });
    return entries
      .filter(
        (entry) =>
          entry['.tag'] === 'folder' && entry.name !== SCRIVX_BACKUP_FOLDER_NAME
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }

  /**
   * Creates a folder on Dropbox (`https://api.dropboxapi.com/2/files/create_folder_v2`).
   * If the folder already exists (`path/conflict/folder`), returns its metadata instead of failing.
   */
  async createFolder(folderPath: string): Promise<DropboxMetadataEntry> {
    const normalized = normalizeDropboxItemPath(folderPath);
    const res = await this.rpcPost<{ metadata: DropboxMetadataEntry }>(
      DROPBOX_CREATE_FOLDER_V2_URL,
      {
        path: normalized,
        autorename: false,
      }
    );

    if (!res.ok) {
      if (res.status === 409 && res.text.includes('conflict/folder')) {
        const existing = await this.getMetadataOrNull(normalized);
        if (existing) return existing;
      }
      throw new Error(
        sanitizeUpstreamApiError(
          res.status,
          res.text,
          'Dropbox 폴더 생성 실패'
        )
      );
    }

    const parsed = res.json();
    return {
      ...parsed.metadata,
      '.tag': 'folder',
    };
  }

  /**
   * Step 8 Section 3.3: Calls `https://api.dropboxapi.com/2/files/get_metadata`
   * to inspect the latest `server_modified` timestamp before saving.
   */
  async getMetadata(path: string): Promise<DropboxMetadataEntry> {
    const normalized = normalizeDropboxItemPath(path);
    const res = await this.rpcPost<DropboxMetadataEntry>(
      DROPBOX_GET_METADATA_URL,
      {
        path: normalized,
        include_deleted: false,
      }
    );
    if (!res.ok) {
      throw new Error(
        sanitizeUpstreamApiError(
          res.status,
          res.text,
          'Dropbox 메타데이터 조회 실패'
        )
      );
    }
    return res.json();
  }

  async getMetadataOrNull(path: string): Promise<DropboxMetadataEntry | null> {
    const normalized = normalizeDropboxItemPath(path);
    const res = await this.rpcPost<DropboxMetadataEntry>(
      DROPBOX_GET_METADATA_URL,
      {
        path: normalized,
        include_deleted: false,
      }
    );
    if (!res.ok) {
      if (isDropboxPathNotFoundError(res.status, res.text)) {
        return null;
      }
      throw new Error(
        sanitizeUpstreamApiError(
          res.status,
          res.text,
          'Dropbox 메타데이터 조회 실패'
        )
      );
    }
    return res.json();
  }

  /**
   * Step 8 Section 3.2: Downloads a UTF-8 file from `https://content.dropboxapi.com/2/files/download`
   * and extracts `server_modified` from the `dropbox-api-result` response header.
   */
  async downloadFileWithMetadata(path: string): Promise<{
    content: string;
    serverModified: string | null;
    metadata: DropboxMetadataEntry | null;
  }> {
    const normalized = normalizeDropboxItemPath(path);
    const token = await this.getAccessToken();
    const effectiveFetch = await resolvePlatformFetch(this.customFetchImpl);

    const res = await effectiveFetch(DROPBOX_DOWNLOAD_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Dropbox-API-Arg': encodeDropboxApiArgHeader({ path: normalized }),
      },
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(
        sanitizeUpstreamApiError(
          res.status,
          errText,
          'Dropbox 파일 다운로드 실패'
        )
      );
    }

    const metadata = parseDropboxApiResultHeader(res.headers);
    const buffer = await res.arrayBuffer();
    const content = new TextDecoder('utf-8').decode(buffer);

    return {
      content,
      serverModified: metadata?.server_modified ?? null,
      metadata,
    };
  }

  async downloadOptionalFileWithMetadata(path: string): Promise<{
    content: string;
    serverModified: string | null;
    metadata: DropboxMetadataEntry | null;
  } | null> {
    const normalized = normalizeDropboxItemPath(path);
    const token = await this.getAccessToken();
    const effectiveFetch = await resolvePlatformFetch(this.customFetchImpl);

    const res = await effectiveFetch(DROPBOX_DOWNLOAD_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Dropbox-API-Arg': encodeDropboxApiArgHeader({ path: normalized }),
      },
    });

    if (!res.ok) {
      const errText = await res.text();
      if (isDropboxPathNotFoundError(res.status, errText)) {
        return null;
      }
      throw new Error(
        sanitizeUpstreamApiError(
          res.status,
          errText,
          'Dropbox 파일 다운로드 실패'
        )
      );
    }

    const metadata = parseDropboxApiResultHeader(res.headers);
    const buffer = await res.arrayBuffer();
    const content = new TextDecoder('utf-8').decode(buffer);

    return {
      content,
      serverModified: metadata?.server_modified ?? null,
      metadata,
    };
  }

  /**
   * Step 8 Section 3.3: Uploads UTF-8 text to `https://content.dropboxapi.com/2/files/upload`
   * with `mode: "overwrite"`.
   */
  async uploadFileText(
    path: string,
    content: string
  ): Promise<DropboxMetadataEntry> {
    const normalized = normalizeDropboxItemPath(path);
    const token = await this.getAccessToken();
    const effectiveFetch = await resolvePlatformFetch(this.customFetchImpl);
    const encodedBytes = new TextEncoder().encode(content);

    const res = await effectiveFetch(DROPBOX_UPLOAD_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Dropbox-API-Arg': encodeDropboxApiArgHeader({
          path: normalized,
          mode: 'overwrite',
          autorename: false,
          mute: false,
        }),
        'Content-Type': 'application/octet-stream',
      },
      body: encodedBytes,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(
        sanitizeUpstreamApiError(res.status, errText, 'Dropbox 파일 업로드 실패')
      );
    }

    return (await res.json()) as DropboxMetadataEntry;
  }

  /**
   * Step 8 Section 3.3: Copies a file on Dropbox via `https://api.dropboxapi.com/2/files/copy_v2`.
   */
  async copyFile(
    fromPath: string,
    toPath: string
  ): Promise<DropboxMetadataEntry> {
    const res = await this.rpcPost<{ metadata: DropboxMetadataEntry }>(
      DROPBOX_COPY_V2_URL,
      {
        from_path: normalizeDropboxItemPath(fromPath),
        to_path: normalizeDropboxItemPath(toPath),
        autorename: true,
      }
    );

    if (!res.ok) {
      throw new Error(
        sanitizeUpstreamApiError(res.status, res.text, 'Dropbox 백업 복사 실패')
      );
    }

    return res.json().metadata;
  }

  /**
   * Permanently deletes a file or folder on Dropbox via `https://api.dropboxapi.com/2/files/delete_v2`.
   * Ignores `path_lookup/not_found` so deleting already-removed UUID folders is idempotent,
   * and refuses root/shallow deletions.
   */
  async deletePath(path: string): Promise<void> {
    const normalized = normalizeDropboxItemPath(path);
    const segments = normalized.split('/').filter(Boolean);
    if (segments.length < 2) {
      throw new Error(
        `보안상 Dropbox 루트 또는 최상위 폴더는 삭제할 수 없습니다: "${normalized}"`
      );
    }

    const res = await this.rpcPost<unknown>(DROPBOX_DELETE_V2_URL, {
      path: normalized,
    });

    if (!res.ok && !isDropboxPathNotFoundError(res.status, res.text)) {
      throw new Error(
        sanitizeUpstreamApiError(res.status, res.text, 'Dropbox 항목 삭제 실패')
      );
    }
  }
}

/**
 * Step 8 Section 3.3: Creates a rolling `.scrivx` backup in `/[프로젝트경로]/_backup_scrivx/`
 * via `https://api.dropboxapi.com/2/files/copy_v2` before structural `.scrivx` updates,
 * retaining the latest 5 backups.
 */
export async function backupDropboxScrivxBeforeUpdate(
  client: DropboxApiClient,
  mapping: DropboxProjectMapping,
  now: Date = new Date()
): Promise<{
  backupFile: DropboxMetadataEntry;
  prunedPaths: string[];
}> {
  const baseName =
    mapping.scrivxFileName.replace(/\.scrivx$/i, '') || 'Project';
  const backupFileName = `${baseName}_backup_${formatBackupTimestamp(now)}.scrivx`;
  const targetPath = joinDropboxPath(mapping.backupFolderPath, backupFileName);

  const backupFile = await client.copyFile(mapping.scrivxPath, targetPath);

  const existingEntries = await client.listFolder(mapping.backupFolderPath, {
    recursive: false,
  });
  const backupFiles = existingEntries
    .filter(
      (entry) =>
        entry['.tag'] === 'file' && entry.name.toLowerCase().endsWith('.scrivx')
    )
    .sort((a, b) => {
      const timeDiff =
        Date.parse(b.server_modified || '') -
        Date.parse(a.server_modified || '');
      if (Number.isFinite(timeDiff) && timeDiff !== 0) {
        return timeDiff;
      }
      return b.name.localeCompare(a.name);
    });

  const prunedPaths: string[] = [];
  if (backupFiles.length > MAX_SCRIVX_BACKUPS) {
    const stale = backupFiles.slice(MAX_SCRIVX_BACKUPS);
    for (const old of stale) {
      const stalePath =
        old.path_display ||
        old.path_lower ||
        joinDropboxPath(mapping.backupFolderPath, old.name);
      await client.deletePath(stalePath);
      prunedPaths.push(stalePath);
    }
  }

  return {
    backupFile,
    prunedPaths,
  };
}

function collectBinderTextUuids(items: BinderItem[]): string[] {
  const result: string[] = [];
  const walk = (nodes: BinderItem[]) => {
    for (const node of nodes) {
      if (node.type === 'Text') {
        result.push(assertSafeScrivenerUuid(node.uuid));
      }
      if (node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(items);
  return result;
}

export interface LoadedDropboxProjectResult {
  projectName: string;
  rawScrivxXml: string;
  binder: BinderItem[];
  documents: Record<string, DocumentData>;
  rawFiles: Record<string, RawScrivenerDocFiles>;
  dropboxMapping: DropboxProjectMapping;
  syncItems: Record<string, SyncItemRecord>;
}

/**
 * Opens a `.scriv` folder on Dropbox by path:
 * 1) Discovers `[이름].scrivx` inside `projectRoot` (or initializes a new Scrivener 3 `.scrivx` if empty).
 * 2) Downloads `[이름].scrivx` via `files/download` and extracts `server_modified` from `dropbox-api-result`.
 * 3) Recursively lists `/[프로젝트경로]/Files/Data` and downloads `content.rtf`, `synopsis.txt`, `notes.rtf`,
 *    extracting each file's `server_modified` timestamp from `dropbox-api-result` for IndexedDB cache & Sync Guard.
 */
export async function openScrivProjectFromDropbox(
  client: DropboxApiClient,
  projectFolder: { pathDisplay: string; name: string }
): Promise<LoadedDropboxProjectResult> {
  const projectRoot = normalizeDropboxItemPath(projectFolder.pathDisplay);
  const rootEntries = await client.listFolder(projectRoot, {
    recursive: false,
  });

  const existingScrivxEntry = rootEntries.find(
    (entry) =>
      entry['.tag'] === 'file' && entry.name.toLowerCase().endsWith('.scrivx')
  );

  const filesFolderPath = joinDropboxPath(projectRoot, 'Files');
  const dataFolderPath = joinDropboxPath(filesFolderPath, 'Data');
  const backupFolderPath = joinDropboxPath(
    projectRoot,
    SCRIVX_BACKUP_FOLDER_NAME
  );

  let scrivxFileName: string;
  let scrivxPath: string;
  let rawScrivxXml: string;
  let scrivxModifiedTime: string;

  if (!existingScrivxEntry) {
    const baseProjectName =
      projectFolder.name.replace(/\.scriv$/i, '').trim() || 'Untitled';
    scrivxFileName = `${baseProjectName}.scrivx`;
    scrivxPath = joinDropboxPath(projectRoot, scrivxFileName);
    rawScrivxXml = EMPTY_SCRIVX_XML;

    const uploadedMeta = await client.uploadFileText(scrivxPath, rawScrivxXml);
    await client.createFolder(dataFolderPath);
    scrivxModifiedTime =
      uploadedMeta.server_modified ?? new Date().toISOString();
  } else {
    scrivxFileName = existingScrivxEntry.name;
    scrivxPath =
      existingScrivxEntry.path_display ||
      existingScrivxEntry.path_lower ||
      joinDropboxPath(projectRoot, scrivxFileName);

    const downloadedScrivx = await client.downloadFileWithMetadata(scrivxPath);
    rawScrivxXml = downloadedScrivx.content;
    scrivxModifiedTime =
      downloadedScrivx.serverModified ??
      existingScrivxEntry.server_modified ??
      new Date().toISOString();
  }

  const binder = parseScrivx(rawScrivxXml);
  const textUuids = collectBinderTextUuids(binder);

  // Discover all existing UUID files inside Files/Data in a single recursive list_folder call
  const dataTreeEntries = await client.listFolder(dataFolderPath, {
    recursive: true,
    maxPages: 10,
  });

  const dataFilesByUuid: Record<string, DropboxDocFileEntry> = {};
  const dataLowerPrefix = `${dataFolderPath.toLowerCase()}/`;

  for (const entry of dataTreeEntries) {
    const entryLower = entry.path_lower || '';
    if (!entryLower.startsWith(dataLowerPrefix)) continue;
    const relative = entryLower.slice(dataLowerPrefix.length);
    const parts = relative.split('/').filter(Boolean);
    if (parts.length === 0) continue;

    if (!isValidScrivenerUuid(parts[0])) continue;
    const uuidKey = assertSafeScrivenerUuid(parts[0]);
    const uuidFolderPath = joinDropboxPath(dataFolderPath, uuidKey);
    if (!dataFilesByUuid[uuidKey]) {
      dataFilesByUuid[uuidKey] = {
        uuid: uuidKey,
        uuidFolderPath,
      };
    }

    if (entry['.tag'] === 'file' && parts.length === 2) {
      const lowerFileName = entry.name.toLowerCase();
      const exactPath =
        entry.path_display || joinDropboxPath(uuidFolderPath, entry.name);
      if (lowerFileName === 'content.rtf') {
        dataFilesByUuid[uuidKey].contentPath = exactPath;
        dataFilesByUuid[uuidKey].contentModifiedTime = entry.server_modified;
      } else if (lowerFileName === 'synopsis.txt') {
        dataFilesByUuid[uuidKey].synopsisPath = exactPath;
        dataFilesByUuid[uuidKey].synopsisModifiedTime = entry.server_modified;
      } else if (lowerFileName === 'notes.rtf') {
        dataFilesByUuid[uuidKey].notesPath = exactPath;
        dataFilesByUuid[uuidKey].notesModifiedTime = entry.server_modified;
      }
    }
  }

  const allUuids = Array.from(
    new Set([
      ...textUuids,
      ...Object.keys(dataFilesByUuid).map(assertSafeScrivenerUuid),
    ])
  );

  const documents: Record<string, DocumentData> = {};
  const rawFiles: Record<string, RawScrivenerDocFiles> = {};
  const syncItems: Record<string, SyncItemRecord> = {
    __scrivx__: {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: scrivxPath,
      serverModifiedTime: scrivxModifiedTime,
      localModifiedTime: null,
      dirty: false,
      requiresBackup: false,
    },
  };

  // Download existing doc files in parallel batches of 6
  const BATCH_SIZE = 6;
  for (let i = 0; i < allUuids.length; i += BATCH_SIZE) {
    const batch = allUuids.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (uuid) => {
        const entry = dataFilesByUuid[uuid];
        const uuidFolderPath =
          entry?.uuidFolderPath ?? joinDropboxPath(dataFolderPath, uuid);

        const contentTargetPath =
          entry?.contentPath ?? joinDropboxPath(uuidFolderPath, 'content.rtf');
        const synopsisTargetPath =
          entry?.synopsisPath ??
          joinDropboxPath(uuidFolderPath, 'synopsis.txt');
        const notesTargetPath =
          entry?.notesPath ?? joinDropboxPath(uuidFolderPath, 'notes.rtf');

        const [contentRes, synopsisRes, notesRes] = await Promise.all([
          entry?.contentPath || !dataTreeEntries.length
            ? client.downloadOptionalFileWithMetadata(contentTargetPath)
            : Promise.resolve(null),
          entry?.synopsisPath || !dataTreeEntries.length
            ? client.downloadOptionalFileWithMetadata(synopsisTargetPath)
            : Promise.resolve(null),
          entry?.notesPath || !dataTreeEntries.length
            ? client.downloadOptionalFileWithMetadata(notesTargetPath)
            : Promise.resolve(null),
        ]);

        const contentRtf = contentRes?.content ?? '';
        const synopsisTxt = synopsisRes?.content ?? '';
        const notesRtf = notesRes?.content ?? '';

        const decodedContent = contentRtf
          ? decodeRtf(contentRtf)
          : { text: '', formats: [] };
        const decodedNotes = notesRtf ? decodeRtfToPlainText(notesRtf) : '';

        documents[uuid] = {
          uuid,
          content: decodedContent.text,
          contentFormats: decodedContent.formats,
          synopsis: synopsisTxt,
          notes: decodedNotes,
        };

        rawFiles[uuid] = {
          contentRtf:
            contentRtf ||
            encodePlainTextToRtf(decodedContent.text, decodedContent.formats),
          synopsisTxt,
          notesRtf: notesRtf || (decodedNotes ? encodePlainTextToRtf(decodedNotes) : ''),
        };

        if (contentRes || synopsisRes || notesRes) {
          dataFilesByUuid[uuid] = {
            uuid,
            uuidFolderPath,
            contentPath: contentRes ? contentTargetPath : entry?.contentPath,
            contentModifiedTime:
              contentRes?.serverModified ?? entry?.contentModifiedTime,
            synopsisPath: synopsisRes
              ? synopsisTargetPath
              : entry?.synopsisPath,
            synopsisModifiedTime:
              synopsisRes?.serverModified ?? entry?.synopsisModifiedTime,
            notesPath: notesRes ? notesTargetPath : entry?.notesPath,
            notesModifiedTime:
              notesRes?.serverModified ?? entry?.notesModifiedTime,
          };
        }

        if (contentRes) {
          syncItems[`${uuid}:content`] = {
            key: `${uuid}:content`,
            kind: 'content',
            uuid,
            fileId: contentTargetPath,
            serverModifiedTime:
              contentRes.serverModified ??
              entry?.contentModifiedTime ??
              null,
            localModifiedTime: null,
            dirty: false,
          };
        }

        if (synopsisRes) {
          syncItems[`${uuid}:synopsis`] = {
            key: `${uuid}:synopsis`,
            kind: 'synopsis',
            uuid,
            fileId: synopsisTargetPath,
            serverModifiedTime:
              synopsisRes.serverModified ??
              entry?.synopsisModifiedTime ??
              null,
            localModifiedTime: null,
            dirty: false,
          };
        }

        if (notesRes) {
          syncItems[`${uuid}:notes`] = {
            key: `${uuid}:notes`,
            kind: 'notes',
            uuid,
            fileId: notesTargetPath,
            serverModifiedTime:
              notesRes.serverModified ?? entry?.notesModifiedTime ?? null,
            localModifiedTime: null,
            dirty: false,
          };
        }
      })
    );
  }

  const dropboxMapping: DropboxProjectMapping = {
    projectRoot,
    projectName: projectFolder.name.endsWith('.scriv')
      ? projectFolder.name
      : `${projectFolder.name}.scriv`,
    scrivxPath,
    scrivxFileName,
    scrivxModifiedTime,
    filesFolderPath,
    dataFolderPath,
    backupFolderPath,
    dataFilesByUuid,
  };

  return {
    projectName: dropboxMapping.projectName,
    rawScrivxXml,
    binder,
    documents,
    rawFiles,
    dropboxMapping,
    syncItems,
  };
}
