import { RawScrivenerDocFiles } from '../../data/mockScrivenerProject';
import {
  BinderItem,
  DriveDocFileEntry,
  DriveProjectMapping,
  SyncConflictInfo,
  SyncItemRecord,
} from '../../types/scrivener';
import { findItemByUuid } from '../../utils/treeUtils';
import {
  backupScrivxBeforeUpdate,
  GoogleDriveApiClient,
} from './googleDriveApi';

/**
 * Compares Google Drive ISO 8601 `modifiedTime` against the locally cached `serverModifiedTime`.
 * Returns true if the cloud file has been modified more recently (e.g. edited on Windows PC Scrivener).
 */
export function isRemoteModifiedNewer(
  remoteModifiedTime: string | null | undefined,
  expectedServerModifiedTime: string | null | undefined
): boolean {
  if (!remoteModifiedTime || !expectedServerModifiedTime) return false;
  const remoteMs = Date.parse(remoteModifiedTime);
  const expectedMs = Date.parse(expectedServerModifiedTime);
  if (Number.isNaN(remoteMs) || Number.isNaN(expectedMs)) {
    return remoteModifiedTime !== expectedServerModifiedTime;
  }
  return remoteMs > expectedMs;
}

/**
 * Formats the conflict-safe split copy title per direction/5.md Section 3.A:
 * `"원래제목 (모바일 사본_날짜)"` -> e.g. `1장. 새벽의 정거장 (모바일 사본_2026-11-01 03:55)`
 */
export function formatMobileCopyTitle(
  originalTitle: string,
  nowDate: Date = new Date()
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${nowDate.getFullYear()}-${pad(nowDate.getMonth() + 1)}-${pad(
      nowDate.getDate()
    )} ` + `${pad(nowDate.getHours())}:${pad(nowDate.getMinutes())}`;
  const base = originalTitle.trim() || '제목 없는 시트';
  return `${base} (모바일 사본_${stamp})`;
}

export interface SyncExecutionInput {
  client: GoogleDriveApiClient;
  mapping: DriveProjectMapping;
  binder: BinderItem[];
  rawScrivxXml: string;
  rawFiles: Record<string, RawScrivenerDocFiles>;
  syncItems: Record<string, SyncItemRecord>;
  forceOverwriteKeys?: Set<string>;
}

export type SyncExecutionResult =
  | {
      status: 'synced';
      mapping: DriveProjectMapping;
      syncItems: Record<string, SyncItemRecord>;
      uploadedKeys: string[];
      backedUpScrivxFileName?: string;
    }
  | {
      status: 'conflict';
      conflict: SyncConflictInfo;
      mapping: DriveProjectMapping;
      syncItems: Record<string, SyncItemRecord>;
      uploadedKeys: string[];
    };

/**
 * Executes smart background synchronization of all `dirty: true` items in `syncItems`:
 * 1. Before overwriting any existing cloud file (`PATCH`), calls `files.get(fileId, fields='modifiedTime')`
 *    and halts immediately with `{ status: 'conflict' }` if the cloud file is newer than `serverModifiedTime`.
 * 2. When updating `.scrivx` due to a binder structural change (`requiresBackup: true`), copies the prior
 *    `.scrivx` into `_backup_scrivx/프로젝트명_backup_YYYYMMDD_HHMMSS.scrivx` and prunes to the 5 latest backups.
 * 3. Creates missing `Files/Data/[UUID]` folders and uploads new files (`POST` multipart) or updates existing (`PATCH`).
 */
export async function syncDirtyItemsToDrive(
  input: SyncExecutionInput
): Promise<SyncExecutionResult> {
  const { client, binder, rawScrivxXml, rawFiles, forceOverwriteKeys } = input;

  const nextMapping: DriveProjectMapping = {
    ...input.mapping,
    dataFoldersByUuid: { ...input.mapping.dataFoldersByUuid },
  };
  const nextSyncItems: Record<string, SyncItemRecord> = { ...input.syncItems };
  const uploadedKeys: string[] = [];
  let backedUpScrivxFileName: string | undefined;

  const dirtyList = Object.values(nextSyncItems).filter((item) => item.dirty);
  if (dirtyList.length === 0) {
    return {
      status: 'synced',
      mapping: nextMapping,
      syncItems: nextSyncItems,
      uploadedKeys,
    };
  }

  // Upload document files (content.rtf / synopsis.txt / notes.rtf) first so newly created UUID data exists
  // before .scrivx points to them, then update .scrivx.
  const orderedDirty = [
    ...dirtyList.filter((i) => i.kind !== 'scrivx'),
    ...dirtyList.filter((i) => i.kind === 'scrivx'),
  ];

  for (const item of orderedDirty) {
    const isForced = forceOverwriteKeys?.has(item.key) ?? false;

    if (item.kind === 'scrivx') {
      const scrivxFileId = item.fileId || nextMapping.scrivxFileId;

      if (!isForced && item.serverModifiedTime) {
        const remoteMeta = await client.getFileMetadata(scrivxFileId);
        if (
          isRemoteModifiedNewer(remoteMeta.modifiedTime, item.serverModifiedTime)
        ) {
          return {
            status: 'conflict',
            conflict: {
              key: item.key,
              kind: 'scrivx',
              fileId: scrivxFileId,
              fileName: nextMapping.scrivxFileName,
              itemTitle: `${nextMapping.projectName} 바인더 구조 (.scrivx)`,
              localModifiedTime:
                item.localModifiedTime ?? new Date().toISOString(),
              expectedServerModifiedTime: item.serverModifiedTime,
              remoteServerModifiedTime: remoteMeta.modifiedTime,
            },
            mapping: nextMapping,
            syncItems: nextSyncItems,
            uploadedKeys,
          };
        }
      }

      // Section 3.B: Rolling .scrivx backup before structural overwrite (keeps latest 5)
      if (item.requiresBackup) {
        const backupRes = await backupScrivxBeforeUpdate(client, nextMapping);
        nextMapping.backupFolderId = backupRes.backupFolderId;
        backedUpScrivxFileName = backupRes.backupFile.name;
      }

      const updatedMeta = await client.updateFileContent(
        scrivxFileId,
        rawScrivxXml,
        'application/xml'
      );

      nextMapping.scrivxModifiedTime = updatedMeta.modifiedTime;
      nextSyncItems[item.key] = {
        ...item,
        fileId: scrivxFileId,
        serverModifiedTime: updatedMeta.modifiedTime,
        dirty: false,
        requiresBackup: false,
      };
      uploadedKeys.push(item.key);
      continue;
    }

    // Document-level file (content.rtf | synopsis.txt | notes.rtf)
    const uuid = item.uuid?.toUpperCase();
    if (!uuid) continue;

    const rawDoc = rawFiles[uuid];
    if (!rawDoc) {
      // Document was permanently deleted locally before sync; clear dirty flag
      nextSyncItems[item.key] = {
        ...item,
        dirty: false,
      };
      continue;
    }

    let docEntry: DriveDocFileEntry | undefined =
      nextMapping.dataFoldersByUuid[uuid];
    if (!docEntry) {
      const createdUuidFolder = await client.createFolder(
        uuid,
        nextMapping.dataFolderId
      );
      docEntry = {
        uuid,
        uuidFolderId: createdUuidFolder.id,
      };
      nextMapping.dataFoldersByUuid[uuid] = docEntry;
    } else {
      docEntry = { ...docEntry };
      nextMapping.dataFoldersByUuid[uuid] = docEntry;
    }

    const fileSpec =
      item.kind === 'content'
        ? {
            fileName: 'content.rtf',
            mimeType: 'application/rtf',
            body: rawDoc.contentRtf,
            existingFileId: item.fileId || docEntry.contentFileId,
          }
        : item.kind === 'synopsis'
          ? {
              fileName: 'synopsis.txt',
              mimeType: 'text/plain',
              body: rawDoc.synopsisTxt,
              existingFileId: item.fileId || docEntry.synopsisFileId,
            }
          : {
              fileName: 'notes.rtf',
              mimeType: 'application/rtf',
              body: rawDoc.notesRtf,
              existingFileId: item.fileId || docEntry.notesFileId,
            };

    if (fileSpec.existingFileId) {
      // Check Sync Guard before overwriting existing cloud file
      if (!isForced && item.serverModifiedTime) {
        const remoteMeta = await client.getFileMetadata(fileSpec.existingFileId);
        if (
          isRemoteModifiedNewer(remoteMeta.modifiedTime, item.serverModifiedTime)
        ) {
          const binderNode = findItemByUuid(binder, uuid);
          return {
            status: 'conflict',
            conflict: {
              key: item.key,
              kind: item.kind,
              uuid,
              fileId: fileSpec.existingFileId,
              fileName: `Files/Data/${uuid}/${fileSpec.fileName}`,
              itemTitle: binderNode?.title || uuid,
              localModifiedTime:
                item.localModifiedTime ?? new Date().toISOString(),
              expectedServerModifiedTime: item.serverModifiedTime,
              remoteServerModifiedTime: remoteMeta.modifiedTime,
            },
            mapping: nextMapping,
            syncItems: nextSyncItems,
            uploadedKeys,
          };
        }
      }

      const updatedMeta = await client.updateFileContent(
        fileSpec.existingFileId,
        fileSpec.body,
        fileSpec.mimeType
      );

      if (item.kind === 'content') {
        docEntry.contentFileId = updatedMeta.id;
        docEntry.contentModifiedTime = updatedMeta.modifiedTime;
      } else if (item.kind === 'synopsis') {
        docEntry.synopsisFileId = updatedMeta.id;
        docEntry.synopsisModifiedTime = updatedMeta.modifiedTime;
      } else {
        docEntry.notesFileId = updatedMeta.id;
        docEntry.notesModifiedTime = updatedMeta.modifiedTime;
      }

      nextSyncItems[item.key] = {
        ...item,
        fileId: updatedMeta.id,
        serverModifiedTime: updatedMeta.modifiedTime,
        dirty: false,
      };
      uploadedKeys.push(item.key);
    } else {
      // Newly created file on mobile -> POST multipart upload
      const createdMeta = await client.createMultipartFile({
        name: fileSpec.fileName,
        parentId: docEntry.uuidFolderId,
        mimeType: fileSpec.mimeType,
        content: fileSpec.body,
      });

      if (item.kind === 'content') {
        docEntry.contentFileId = createdMeta.id;
        docEntry.contentModifiedTime = createdMeta.modifiedTime;
      } else if (item.kind === 'synopsis') {
        docEntry.synopsisFileId = createdMeta.id;
        docEntry.synopsisModifiedTime = createdMeta.modifiedTime;
      } else {
        docEntry.notesFileId = createdMeta.id;
        docEntry.notesModifiedTime = createdMeta.modifiedTime;
      }

      nextSyncItems[item.key] = {
        ...item,
        fileId: createdMeta.id,
        serverModifiedTime: createdMeta.modifiedTime,
        dirty: false,
      };
      uploadedKeys.push(item.key);
    }
  }

  return {
    status: 'synced',
    mapping: nextMapping,
    syncItems: nextSyncItems,
    uploadedKeys,
    backedUpScrivxFileName,
  };
}
