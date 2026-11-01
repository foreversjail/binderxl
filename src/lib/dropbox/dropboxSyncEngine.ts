import { RawScrivenerDocFiles } from '../../data/mockScrivenerProject';
import {
  BinderItem,
  DropboxDocFileEntry,
  DropboxProjectMapping,
  SyncConflictInfo,
  SyncItemRecord,
} from '../../types/scrivener';
import { findItemByUuid } from '../../utils/treeUtils';
import { isRemoteModifiedNewer } from '../drive/syncEngine';
import {
  backupDropboxScrivxBeforeUpdate,
  DropboxApiClient,
  joinDropboxPath,
} from './dropboxApi';

export interface DropboxSyncExecutionInput {
  client: DropboxApiClient;
  mapping: DropboxProjectMapping;
  binder: BinderItem[];
  rawScrivxXml: string;
  rawFiles: Record<string, RawScrivenerDocFiles>;
  syncItems: Record<string, SyncItemRecord>;
  forceOverwriteKeys?: Set<string>;
}

export type DropboxSyncExecutionResult =
  | {
      status: 'synced';
      mapping: DropboxProjectMapping;
      syncItems: Record<string, SyncItemRecord>;
      uploadedKeys: string[];
      backedUpScrivxFileName?: string;
    }
  | {
      status: 'conflict';
      conflict: SyncConflictInfo;
      mapping: DropboxProjectMapping;
      syncItems: Record<string, SyncItemRecord>;
      uploadedKeys: string[];
    };

/**
 * Step 8 Section 3.3: Executes path-based Dropbox synchronization with Smart Conflict Guard:
 * 1. Immediately before saving each file, calls `https://api.dropboxapi.com/2/files/get_metadata`
 *    to check the latest `server_modified` timestamp on Dropbox.
 * 2. If `server_modified` is newer than the locally cached `serverModifiedTime`, halts upload
 *    and returns `{ status: 'conflict' }` so the Smart Conflict Resolution Modal opens.
 * 3. Before modifying `.scrivx` structurally (`requiresBackup: true`), calls `files/copy_v2`
 *    to create a rolling backup inside `/[프로젝트경로]/_backup_scrivx/` (retaining latest 5).
 * 4. Uploads RTF-encoded body / synopsis / notes and `.scrivx` XML via `files/upload` (`mode: "overwrite"`).
 */
export async function syncDirtyItemsToDropbox(
  input: DropboxSyncExecutionInput
): Promise<DropboxSyncExecutionResult> {
  const { client, binder, rawScrivxXml, rawFiles, forceOverwriteKeys } = input;

  const nextMapping: DropboxProjectMapping = {
    ...input.mapping,
    dataFilesByUuid: { ...input.mapping.dataFilesByUuid },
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

  // Upload document files (`content.rtf`, `synopsis.txt`, `notes.rtf`) first, then `.scrivx`
  const orderedDirty = [
    ...dirtyList.filter((i) => i.kind !== 'scrivx'),
    ...dirtyList.filter((i) => i.kind === 'scrivx'),
  ];

  for (const item of orderedDirty) {
    const isForced = forceOverwriteKeys?.has(item.key) ?? false;

    if (item.kind === 'scrivx') {
      const scrivxPath = item.fileId || nextMapping.scrivxPath;

      if (!isForced) {
        const remoteMeta = await client.getMetadataOrNull(scrivxPath);
        if (
          remoteMeta?.server_modified &&
          item.serverModifiedTime &&
          isRemoteModifiedNewer(
            remoteMeta.server_modified,
            item.serverModifiedTime
          )
        ) {
          return {
            status: 'conflict',
            conflict: {
              key: item.key,
              kind: 'scrivx',
              fileId: scrivxPath,
              fileName: nextMapping.scrivxFileName,
              itemTitle: `${nextMapping.projectName} 바인더 구조 (.scrivx)`,
              localModifiedTime:
                item.localModifiedTime ?? new Date().toISOString(),
              expectedServerModifiedTime: item.serverModifiedTime,
              remoteServerModifiedTime: remoteMeta.server_modified,
              provider: 'dropbox',
            },
            mapping: nextMapping,
            syncItems: nextSyncItems,
            uploadedKeys,
          };
        }
      }

      if (item.requiresBackup) {
        const backupRes = await backupDropboxScrivxBeforeUpdate(
          client,
          nextMapping
        );
        backedUpScrivxFileName = backupRes.backupFile.name;
      }

      const uploadedMeta = await client.uploadFileText(
        scrivxPath,
        rawScrivxXml
      );
      const updatedServerTime =
        uploadedMeta.server_modified ?? new Date().toISOString();

      nextMapping.scrivxModifiedTime = updatedServerTime;
      nextSyncItems[item.key] = {
        ...item,
        fileId: scrivxPath,
        serverModifiedTime: updatedServerTime,
        dirty: false,
        requiresBackup: false,
      };
      uploadedKeys.push(item.key);
      continue;
    }

    // Document-level file (`content.rtf` | `synopsis.txt` | `notes.rtf`)
    const uuid = item.uuid?.toUpperCase();
    if (!uuid) continue;

    const rawDoc = rawFiles[uuid];
    if (!rawDoc) {
      nextSyncItems[item.key] = {
        ...item,
        dirty: false,
      };
      continue;
    }

    const uuidFolderPath = joinDropboxPath(nextMapping.dataFolderPath, uuid);
    const existingEntry: DropboxDocFileEntry = nextMapping.dataFilesByUuid[
      uuid
    ] ?? {
      uuid,
      uuidFolderPath,
    };

    const fileSpec =
      item.kind === 'content'
        ? {
            fileName: 'content.rtf',
            targetPath:
              existingEntry.contentPath ??
              joinDropboxPath(uuidFolderPath, 'content.rtf'),
            body: rawDoc.contentRtf ?? '',
          }
        : item.kind === 'synopsis'
          ? {
              fileName: 'synopsis.txt',
              targetPath:
                existingEntry.synopsisPath ??
                joinDropboxPath(uuidFolderPath, 'synopsis.txt'),
              body: rawDoc.synopsisTxt ?? '',
            }
          : {
              fileName: 'notes.rtf',
              targetPath:
                existingEntry.notesPath ??
                joinDropboxPath(uuidFolderPath, 'notes.rtf'),
              body: rawDoc.notesRtf ?? '',
            };

    if (!isForced) {
      const remoteMeta = await client.getMetadataOrNull(fileSpec.targetPath);
      if (
        remoteMeta?.server_modified &&
        item.serverModifiedTime &&
        isRemoteModifiedNewer(
          remoteMeta.server_modified,
          item.serverModifiedTime
        )
      ) {
        const binderItem = findItemByUuid(binder, uuid);
        const kindLabel =
          item.kind === 'content'
            ? '본문'
            : item.kind === 'synopsis'
              ? '시놉시스'
              : '문서 노트';

        return {
          status: 'conflict',
          conflict: {
            key: item.key,
            kind: item.kind,
            uuid,
            fileId: fileSpec.targetPath,
            fileName: fileSpec.fileName,
            itemTitle: `${binderItem?.title ?? uuid} (${kindLabel})`,
            localModifiedTime:
              item.localModifiedTime ?? new Date().toISOString(),
            expectedServerModifiedTime: item.serverModifiedTime,
            remoteServerModifiedTime: remoteMeta.server_modified,
            provider: 'dropbox',
          },
          mapping: nextMapping,
          syncItems: nextSyncItems,
          uploadedKeys,
        };
      }
    }

    const uploadedMeta = await client.uploadFileText(
      fileSpec.targetPath,
      fileSpec.body
    );
    const updatedServerTime =
      uploadedMeta.server_modified ?? new Date().toISOString();

    const updatedDocEntry: DropboxDocFileEntry = {
      ...existingEntry,
      uuidFolderPath,
    };
    if (item.kind === 'content') {
      updatedDocEntry.contentPath = fileSpec.targetPath;
      updatedDocEntry.contentModifiedTime = updatedServerTime;
    } else if (item.kind === 'synopsis') {
      updatedDocEntry.synopsisPath = fileSpec.targetPath;
      updatedDocEntry.synopsisModifiedTime = updatedServerTime;
    } else {
      updatedDocEntry.notesPath = fileSpec.targetPath;
      updatedDocEntry.notesModifiedTime = updatedServerTime;
    }
    nextMapping.dataFilesByUuid[uuid] = updatedDocEntry;

    nextSyncItems[item.key] = {
      ...item,
      fileId: fileSpec.targetPath,
      serverModifiedTime: updatedServerTime,
      dirty: false,
    };
    uploadedKeys.push(item.key);
  }

  return {
    status: 'synced',
    mapping: nextMapping,
    syncItems: nextSyncItems,
    uploadedKeys,
    backedUpScrivxFileName,
  };
}
