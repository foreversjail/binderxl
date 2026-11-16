import {
  BinderItem,
  DocumentData,
  DriveDocFileEntry,
  DriveProjectMapping,
  DriveScrivFolderSummary,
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
import { resolvePlatformFetch } from './googleAuth';

export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
export const SCRIVX_BACKUP_FOLDER_NAME = '_backup_scrivx';
export const MAX_SCRIVX_BACKUPS = 5;

const SAFE_DRIVE_FILE_ID_REGEX = /^[A-Za-z0-9_-]{1,256}$/;

export interface DriveFileMetadata {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  createdTime?: string;
  parents?: string[];
}

interface DriveListResponse {
  files?: DriveFileMetadata[];
  nextPageToken?: string;
}

export interface GoogleDriveApiClientOptions {
  getAccessToken: () => Promise<string>;
  fetchImpl?: typeof fetch;
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function assertSafeDriveDeletableFileId(fileId: string): string {
  const trimmed = typeof fileId === 'string' ? fileId.trim() : '';
  if (
    !trimmed ||
    trimmed.toLowerCase() === 'root' ||
    !SAFE_DRIVE_FILE_ID_REGEX.test(trimmed)
  ) {
    throw new Error(
      `보안상 허용되지 않는 Google Drive 삭제 대상 ID입니다: "${String(fileId).slice(0, 48)}"`
    );
  }
  return trimmed;
}

/**
 * Formats a backup timestamp as `YYYYMMDD_HHMMSS` per direction/5.md Section 3.B:
 * `프로젝트명_backup_YYYYMMDD_HHMMSS.scrivx`
 */
export function formatBackupTimestamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}` +
    `${pad(date.getMonth() + 1)}` +
    `${pad(date.getDate())}_` +
    `${pad(date.getHours())}` +
    `${pad(date.getMinutes())}` +
    `${pad(date.getSeconds())}`
  );
}

/**
 * Google Drive API v3 REST Client supporting `.scriv` folder discovery,
 * interactive Drive folder browsing/selection, Scrivener ID mapping,
 * media download/upload, Sync Guard metadata checks, and `.scrivx` rolling backups.
 */
export class GoogleDriveApiClient {
  private readonly getAccessToken: () => Promise<string>;
  private readonly customFetchImpl?: typeof fetch;

  constructor(options: GoogleDriveApiClientOptions) {
    this.getAccessToken = options.getAccessToken;
    this.customFetchImpl = options.fetchImpl;
  }

  private async authorizedFetch(
    url: string,
    init: RequestInit = {}
  ): Promise<Response> {
    const [token, effectiveFetch] = await Promise.all([
      this.getAccessToken(),
      resolvePlatformFetch(this.customFetchImpl),
    ]);
    const headers = new Headers(init.headers ?? {});
    headers.set('Authorization', `Bearer ${token}`);

    const response = await effectiveFetch(url, {
      ...init,
      headers,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        sanitizeUpstreamApiError(
          response.status,
          detail || response.statusText,
          'Google Drive API 오류'
        )
      );
    }

    return response;
  }

  /**
   * Lists all Scrivener project folders in the user's Google Drive:
   * 1) Folders whose name ends with `.scriv`
   * 2) Parent folders of `.scrivx` files (even if the folder was uploaded without `.scriv` suffix),
   *    automatically excluding `_backup_scrivx` backup folders.
   */
  async listScrivProjects(): Promise<DriveScrivFolderSummary[]> {
    const folderQ = `mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false and name contains '.scriv'`;
    const folderParams = new URLSearchParams({
      q: folderQ,
      fields: 'files(id,name,mimeType,modifiedTime,parents),nextPageToken',
      orderBy: 'modifiedTime desc',
      pageSize: '100',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });

    const scrivxQ = `mimeType != '${DRIVE_FOLDER_MIME}' and trashed = false and name contains '.scrivx'`;
    const scrivxParams = new URLSearchParams({
      q: scrivxQ,
      fields: 'files(id,name,mimeType,modifiedTime,parents),nextPageToken',
      pageSize: '100',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });

    const [folderRes, scrivxRes] = await Promise.all([
      this.authorizedFetch(`${DRIVE_API_BASE}/files?${folderParams.toString()}`),
      this.authorizedFetch(`${DRIVE_API_BASE}/files?${scrivxParams.toString()}`).catch(
        () => null
      ),
    ]);

    const folderData = (await folderRes.json()) as DriveListResponse;
    const byId = new Map<string, DriveScrivFolderSummary>();

    for (const f of folderData.files ?? []) {
      if (
        f.name.toLowerCase().endsWith('.scriv') &&
        f.name !== SCRIVX_BACKUP_FOLDER_NAME
      ) {
        byId.set(f.id, {
          id: f.id,
          name: f.name,
          modifiedTime: f.modifiedTime,
        });
      }
    }

    if (scrivxRes) {
      const scrivxData = (await scrivxRes.json()) as DriveListResponse;
      const missingParentIds = new Set<string>();

      for (const sx of scrivxData.files ?? []) {
        const lower = sx.name.toLowerCase();
        if (!lower.endsWith('.scrivx')) continue;
        if (/_backup_\d{8}_\d{6}/i.test(sx.name)) continue;

        const parentId = sx.parents?.[0];
        if (parentId && parentId !== 'root' && !byId.has(parentId)) {
          missingParentIds.add(parentId);
        }
      }

      if (missingParentIds.size > 0) {
        await Promise.all(
          Array.from(missingParentIds).map(async (parentId) => {
            try {
              const parentMeta = await this.getFileMetadata(parentId);
              if (
                parentMeta.mimeType === DRIVE_FOLDER_MIME &&
                parentMeta.name !== SCRIVX_BACKUP_FOLDER_NAME
              ) {
                byId.set(parentMeta.id, {
                  id: parentMeta.id,
                  name: parentMeta.name,
                  modifiedTime: parentMeta.modifiedTime,
                });
              }
            } catch {
              // ignore inaccessible parent folders
            }
          })
        );
      }
    }

    return Array.from(byId.values()).sort(
      (a, b) => Date.parse(b.modifiedTime) - Date.parse(a.modifiedTime)
    );
  }

  /**
   * Lists subfolders (`mimeType = 'application/vnd.google-apps.folder'`) inside `parentFolderId`
   * (or `sharedWithMe = true` folders) for the interactive Google Drive Folder Picker UI.
   */
  async listDriveFolders(
    parentFolderId = 'root',
    options?: { sharedWithMe?: boolean }
  ): Promise<DriveFileMetadata[]> {
    const folders: DriveFileMetadata[] = [];
    let pageToken: string | undefined;

    do {
      const q = options?.sharedWithMe
        ? `mimeType = '${DRIVE_FOLDER_MIME}' and sharedWithMe = true and trashed = false`
        : `'${escapeDriveQueryValue(parentFolderId)}' in parents and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`;

      const params = new URLSearchParams({
        q,
        fields:
          'files(id,name,mimeType,modifiedTime,createdTime,parents),nextPageToken',
        orderBy: 'name',
        pageSize: '200',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      });
      if (pageToken) {
        params.set('pageToken', pageToken);
      }

      const res = await this.authorizedFetch(
        `${DRIVE_API_BASE}/files?${params.toString()}`
      );
      const data = (await res.json()) as DriveListResponse;
      if (data.files) {
        folders.push(
          ...data.files.filter((f) => f.name !== SCRIVX_BACKUP_FOLDER_NAME)
        );
      }
      pageToken = data.nextPageToken;
    } while (pageToken);

    // Put `.scriv` project folders at the top, then alphabetical
    return folders.sort((a, b) => {
      const aScriv = a.name.toLowerCase().endsWith('.scriv') ? 0 : 1;
      const bScriv = b.name.toLowerCase().endsWith('.scriv') ? 0 : 1;
      if (aScriv !== bScriv) return aScriv - bScriv;
      return a.name.localeCompare(b.name, 'ko-KR');
    });
  }

  /**
   * Lists all non-trashed children inside a specific Google Drive folder ID,
   * automatically following `nextPageToken` pagination.
   */
  async listChildren(
    parentFolderId: string,
    extraQuery?: string
  ): Promise<DriveFileMetadata[]> {
    const allFiles: DriveFileMetadata[] = [];
    let pageToken: string | undefined;

    do {
      const baseQ = `'${escapeDriveQueryValue(parentFolderId)}' in parents and trashed = false`;
      const q = extraQuery ? `${baseQ} and (${extraQuery})` : baseQ;
      const params = new URLSearchParams({
        q,
        fields:
          'files(id,name,mimeType,modifiedTime,createdTime,parents),nextPageToken',
        pageSize: '200',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      });
      if (pageToken) {
        params.set('pageToken', pageToken);
      }

      const res = await this.authorizedFetch(
        `${DRIVE_API_BASE}/files?${params.toString()}`
      );
      const data = (await res.json()) as DriveListResponse;
      if (data.files) {
        allFiles.push(...data.files);
      }
      pageToken = data.nextPageToken;
    } while (pageToken);

    return allFiles;
  }

  /**
   * Queries `files.get(fileId, fields='id,name,mimeType,modifiedTime')` right before
   * overwriting a cloud file to power Sync Guard conflict detection (direction/5.md Section 3.A).
   */
  async getFileMetadata(fileId: string): Promise<DriveFileMetadata> {
    const params = new URLSearchParams({
      fields: 'id,name,mimeType,modifiedTime,createdTime,parents',
      supportsAllDrives: 'true',
    });
    const res = await this.authorizedFetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?${params.toString()}`
    );
    return (await res.json()) as DriveFileMetadata;
  }

  /**
   * Downloads raw text/RTF/XML content of a Drive file (`alt=media`).
   */
  async downloadFileText(fileId: string): Promise<string> {
    const res = await this.authorizedFetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`
    );
    return await res.text();
  }

  /**
   * Creates a subfolder inside `parentId`.
   */
  async createFolder(
    name: string,
    parentId: string
  ): Promise<DriveFileMetadata> {
    const res = await this.authorizedFetch(
      `${DRIVE_API_BASE}/files?fields=id,name,mimeType,modifiedTime,parents&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({
          name,
          mimeType: DRIVE_FOLDER_MIME,
          parents: [parentId],
        }),
      }
    );
    return (await res.json()) as DriveFileMetadata;
  }

  /**
   * Creates a new file in `parentId` using Google Drive multipart upload (`POST`).
   */
  async createMultipartFile(params: {
    name: string;
    parentId: string;
    mimeType: string;
    content: string;
  }): Promise<DriveFileMetadata> {
    const boundary = `binderxl_boundary_${Date.now().toString(36)}`;
    const metadataJson = JSON.stringify({
      name: params.name,
      parents: [params.parentId],
      mimeType: params.mimeType,
    });

    const multipartBody =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadataJson}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${params.mimeType}; charset=UTF-8\r\n\r\n` +
      `${params.content}\r\n` +
      `--${boundary}--`;

    const res = await this.authorizedFetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,parents&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      }
    );
    return (await res.json()) as DriveFileMetadata;
  }

  /**
   * Updates an existing Drive file's content (`PATCH /upload/drive/v3/files/{fileId}?uploadType=media`).
   */
  async updateFileContent(
    fileId: string,
    content: string,
    mimeType = 'text/plain'
  ): Promise<DriveFileMetadata> {
    const res = await this.authorizedFetch(
      `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,modifiedTime&supportsAllDrives=true`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': `${mimeType}; charset=UTF-8`,
        },
        body: content,
      }
    );
    return (await res.json()) as DriveFileMetadata;
  }

  /**
   * Copies an existing Drive file into `parentId` with `newName` (`files.copy`).
   */
  async copyFile(
    fileId: string,
    newName: string,
    parentId: string
  ): Promise<DriveFileMetadata> {
    const res = await this.authorizedFetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/copy?fields=id,name,mimeType,modifiedTime,createdTime&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({
          name: newName,
          parents: [parentId],
        }),
      }
    );
    return (await res.json()) as DriveFileMetadata;
  }

  /**
   * Deletes a Drive file by ID (`files.delete`), guarding against `'root'` or malformed IDs.
   */
  async deleteFile(fileId: string): Promise<void> {
    const safeId = assertSafeDriveDeletableFileId(fileId);
    await this.authorizedFetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(safeId)}?supportsAllDrives=true`,
      {
        method: 'DELETE',
      }
    );
  }
}

/**
 * Builds the complete Scrivener 3 Google Drive ID mapping table for a selected folder:
 * - Resolves into a single `.scriv` child subfolder if a parent container folder was selected
 * - Initializes a clean Scrivener 3 structure (`<Name>.scrivx` + `Files/Data/`) if an empty folder was selected
 * - Maps `.scrivx`, `Files/`, `Files/Data/`, and `Files/Data/[UUID]/` file IDs & `modifiedTime`s
 */
export async function buildDriveProjectMapping(
  client: GoogleDriveApiClient,
  projectFolder: { id: string; name: string }
): Promise<DriveProjectMapping> {
  let effectiveFolder = { ...projectFolder };
  let rootChildren = await client.listChildren(effectiveFolder.id);

  let scrivxFile = rootChildren.find(
    (f) =>
      f.mimeType !== DRIVE_FOLDER_MIME &&
      f.name.toLowerCase().endsWith('.scrivx')
  );

  // Smart Subfolder Resolution: if user picked a parent folder containing a single .scriv subfolder
  // (or a single child directory holding .scrivx), automatically step into it.
  if (!scrivxFile) {
    const subFolders = rootChildren.filter(
      (f) =>
        f.mimeType === DRIVE_FOLDER_MIME && f.name !== SCRIVX_BACKUP_FOLDER_NAME
    );
    const scrivSubFolders = subFolders.filter((f) =>
      f.name.toLowerCase().endsWith('.scriv')
    );
    const candidate =
      scrivSubFolders.length === 1
        ? scrivSubFolders[0]
        : subFolders.length === 1 && rootChildren.length === 1
          ? subFolders[0]
          : null;

    if (candidate) {
      const subChildren = await client
        .listChildren(candidate.id)
        .catch(() => [] as DriveFileMetadata[]);
      const subScrivx = subChildren.find(
        (f) =>
          f.mimeType !== DRIVE_FOLDER_MIME &&
          f.name.toLowerCase().endsWith('.scrivx')
      );
      if (subScrivx) {
        effectiveFolder = { id: candidate.id, name: candidate.name };
        rootChildren = subChildren;
        scrivxFile = subScrivx;
      }
    }
  }

  // Empty Folder Initialization: if user selected a brand-new empty folder in Google Drive
  // (excluding root), initialize `<FolderName>.scrivx` + `Files/Data` automatically!
  if (!scrivxFile && rootChildren.length === 0 && effectiveFolder.id !== 'root') {
    const baseTitle =
      effectiveFolder.name.replace(/\.scriv$/i, '').trim() || 'NewProject';
    const scrivxName = `${baseTitle}.scrivx`;
    scrivxFile = await client.createMultipartFile({
      name: scrivxName,
      parentId: effectiveFolder.id,
      mimeType: 'application/xml',
      content: EMPTY_SCRIVX_XML,
    });
  }

  if (!scrivxFile) {
    throw new Error(
      `선택한 '${effectiveFolder.name}' 폴더 내부에 .scrivx 설계도 파일이 없습니다. (.scriv 프로젝트 폴더이거나 비어 있는 새 폴더를 선택해 주세요.)`
    );
  }

  let filesFolder = rootChildren.find(
    (f) =>
      f.mimeType === DRIVE_FOLDER_MIME && f.name.toLowerCase() === 'files'
  );
  if (!filesFolder) {
    filesFolder = await client.createFolder('Files', effectiveFolder.id);
  }

  const backupFolder = rootChildren.find(
    (f) =>
      f.mimeType === DRIVE_FOLDER_MIME &&
      f.name === SCRIVX_BACKUP_FOLDER_NAME
  );

  const filesChildren = await client.listChildren(filesFolder.id);
  let dataFolder = filesChildren.find(
    (f) => f.mimeType === DRIVE_FOLDER_MIME && f.name.toLowerCase() === 'data'
  );
  if (!dataFolder) {
    dataFolder = await client.createFolder('Data', filesFolder.id);
  }

  const uuidFolders = (await client.listChildren(dataFolder.id)).filter(
    (f) => f.mimeType === DRIVE_FOLDER_MIME && isValidScrivenerUuid(f.name)
  );

  const dataFoldersByUuid: Record<string, DriveDocFileEntry> = {};

  await Promise.all(
    uuidFolders.map(async (uFolder) => {
      const uuid = assertSafeScrivenerUuid(uFolder.name);
      const innerFiles = await client.listChildren(uFolder.id);
      const entry: DriveDocFileEntry = {
        uuid,
        uuidFolderId: uFolder.id,
      };

      for (const file of innerFiles) {
        const lower = file.name.toLowerCase();
        if (lower === 'content.rtf') {
          entry.contentFileId = file.id;
          entry.contentModifiedTime = file.modifiedTime;
        } else if (lower === 'synopsis.txt') {
          entry.synopsisFileId = file.id;
          entry.synopsisModifiedTime = file.modifiedTime;
        } else if (lower === 'notes.rtf') {
          entry.notesFileId = file.id;
          entry.notesModifiedTime = file.modifiedTime;
        }
      }

      dataFoldersByUuid[uuid] = entry;
    })
  );

  const normalizedProjectName = effectiveFolder.name
    .toLowerCase()
    .endsWith('.scriv')
    ? effectiveFolder.name
    : scrivxFile.name.replace(/\.scrivx$/i, '.scriv');

  return {
    projectFolderId: effectiveFolder.id,
    projectName: normalizedProjectName,
    scrivxFileId: scrivxFile.id,
    scrivxFileName: scrivxFile.name,
    scrivxModifiedTime: scrivxFile.modifiedTime,
    filesFolderId: filesFolder.id,
    dataFolderId: dataFolder.id,
    backupFolderId: backupFolder?.id,
    dataFoldersByUuid,
  };
}

function collectBinderUuids(items: BinderItem[]): string[] {
  const result: string[] = [];
  for (const item of items) {
    result.push(assertSafeScrivenerUuid(item.uuid));
    if (item.children.length > 0) {
      result.push(...collectBinderUuids(item.children));
    }
  }
  return result;
}

/**
 * Opens a `.scriv` project from Google Drive, downloading `.scrivx` and all mapped
 * `content.rtf`, `synopsis.txt`, and `notes.rtf` files, decoding Windows Korean RTF,
 * and recording `serverModifiedTime` for every file for Offline-First caching & Sync Guard.
 */
export async function openScrivProjectFromDrive(
  client: GoogleDriveApiClient,
  projectFolder: { id: string; name: string }
): Promise<{
  mapping: DriveProjectMapping;
  rawScrivxXml: string;
  rawFiles: Record<string, RawScrivenerDocFiles>;
  binder: BinderItem[];
  documents: Record<string, DocumentData>;
  syncItems: Record<string, SyncItemRecord>;
}> {
  const mapping = await buildDriveProjectMapping(client, projectFolder);
  const rawScrivxXml = await client.downloadFileText(mapping.scrivxFileId);
  const binder = parseScrivx(rawScrivxXml);

  const allUuids = Array.from(
    new Set([
      ...collectBinderUuids(binder),
      ...Object.keys(mapping.dataFoldersByUuid).map(assertSafeScrivenerUuid),
    ])
  );

  const rawFiles: Record<string, RawScrivenerDocFiles> = {};
  const documents: Record<string, DocumentData> = {};
  const syncItems: Record<string, SyncItemRecord> = {
    __scrivx__: {
      key: '__scrivx__',
      kind: 'scrivx',
      fileId: mapping.scrivxFileId,
      serverModifiedTime: mapping.scrivxModifiedTime,
      localModifiedTime: null,
      dirty: false,
      requiresBackup: false,
    },
  };

  await Promise.all(
    allUuids.map(async (uuid) => {
      const entry = mapping.dataFoldersByUuid[uuid];
      const [contentRtf, synopsisTxt, notesRtf] = await Promise.all([
        entry?.contentFileId
          ? client.downloadFileText(entry.contentFileId)
          : Promise.resolve(''),
        entry?.synopsisFileId
          ? client.downloadFileText(entry.synopsisFileId)
          : Promise.resolve(''),
        entry?.notesFileId
          ? client.downloadFileText(entry.notesFileId)
          : Promise.resolve(''),
      ]);

      rawFiles[uuid] = {
        contentRtf: contentRtf || encodePlainTextToRtf(''),
        synopsisTxt,
        notesRtf,
      };

      const decodedContent = contentRtf
        ? decodeRtf(contentRtf)
        : { text: '', formats: [] };

      documents[uuid] = {
        uuid,
        content: decodedContent.text,
        contentFormats: decodedContent.formats,
        synopsis: synopsisTxt,
        notes: notesRtf ? decodeRtfToPlainText(notesRtf) : '',
      };

      if (entry?.contentFileId) {
        syncItems[`${uuid}:content`] = {
          key: `${uuid}:content`,
          kind: 'content',
          uuid,
          fileId: entry.contentFileId,
          serverModifiedTime: entry.contentModifiedTime ?? null,
          localModifiedTime: null,
          dirty: false,
        };
      }
      if (entry?.synopsisFileId) {
        syncItems[`${uuid}:synopsis`] = {
          key: `${uuid}:synopsis`,
          kind: 'synopsis',
          uuid,
          fileId: entry.synopsisFileId,
          serverModifiedTime: entry.synopsisModifiedTime ?? null,
          localModifiedTime: null,
          dirty: false,
        };
      }
      if (entry?.notesFileId) {
        syncItems[`${uuid}:notes`] = {
          key: `${uuid}:notes`,
          kind: 'notes',
          uuid,
          fileId: entry.notesFileId,
          serverModifiedTime: entry.notesModifiedTime ?? null,
          localModifiedTime: null,
          dirty: false,
        };
      }
    })
  );

  return {
    mapping,
    rawScrivxXml,
    rawFiles,
    binder,
    documents,
    syncItems,
  };
}

/**
 * Rolling `.scrivx` backup safety function (direction/5.md Section 3.B):
 * Copies the current cloud `.scrivx` file into `_backup_scrivx/` named
 * `프로젝트명_backup_YYYYMMDD_HHMMSS.scrivx` BEFORE overwriting `.scrivx`,
 * and retains only the 5 most recent backups.
 */
export async function backupScrivxBeforeUpdate(
  client: GoogleDriveApiClient,
  mapping: DriveProjectMapping,
  nowDate: Date = new Date()
): Promise<{
  backupFile: DriveFileMetadata;
  backupFolderId: string;
  retainedCount: number;
  deletedBackupIds: string[];
}> {
  let backupFolderId = mapping.backupFolderId;

  if (!backupFolderId) {
    const rootChildren = await client.listChildren(mapping.projectFolderId);
    const existingBackupFolder = rootChildren.find(
      (f) =>
        f.mimeType === DRIVE_FOLDER_MIME &&
        f.name === SCRIVX_BACKUP_FOLDER_NAME
    );
    if (existingBackupFolder) {
      backupFolderId = existingBackupFolder.id;
    } else {
      const created = await client.createFolder(
        SCRIVX_BACKUP_FOLDER_NAME,
        mapping.projectFolderId
      );
      backupFolderId = created.id;
    }
  }

  const baseProjectTitle =
    mapping.projectName.replace(/\.scriv$/i, '').trim() || 'Project';
  const backupFileName = `${baseProjectTitle}_backup_${formatBackupTimestamp(
    nowDate
  )}.scrivx`;

  const backupFile = await client.copyFile(
    mapping.scrivxFileId,
    backupFileName,
    backupFolderId
  );

  // List all .scrivx backups in _backup_scrivx and keep only the latest 5
  const allBackups = (await client.listChildren(backupFolderId)).filter(
    (f) =>
      f.mimeType !== DRIVE_FOLDER_MIME &&
      f.name.toLowerCase().endsWith('.scrivx')
  );

  // Sort newest first by backup filename timestamp or modifiedTime
  allBackups.sort((a, b) => {
    const byName = b.name.localeCompare(a.name);
    if (byName !== 0) return byName;
    return Date.parse(b.modifiedTime) - Date.parse(a.modifiedTime);
  });

  const excessBackups = allBackups.slice(MAX_SCRIVX_BACKUPS);
  const deletedBackupIds: string[] = [];

  for (const oldFile of excessBackups) {
    await client.deleteFile(oldFile.id);
    deletedBackupIds.push(oldFile.id);
  }

  return {
    backupFile,
    backupFolderId,
    retainedCount: allBackups.length - deletedBackupIds.length,
    deletedBackupIds,
  };
}
