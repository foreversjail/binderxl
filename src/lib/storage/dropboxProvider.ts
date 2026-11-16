import { RawScrivenerDocFiles } from '../../data/mockScrivenerProject';
import {
  DropboxProjectMapping,
  SyncConflictInfo,
} from '../../types/scrivener';
import { isRemoteModifiedNewer } from '../drive/syncEngine';
import { SCRIVX_BACKUP_FOLDER_NAME } from '../drive/googleDriveApi';
import {
  backupDropboxScrivxBeforeUpdate,
  DropboxApiClient,
  joinDropboxPath,
  normalizeDropboxItemPath,
} from '../dropbox/dropboxApi';
import { assertSafeScrivenerUuid } from '../scrivener';
import { StorageProjectSummary, StorageProvider } from './types';

export class DropboxConflictError extends Error {
  readonly conflict: SyncConflictInfo;

  constructor(conflict: SyncConflictInfo) {
    super(
      `Dropbox 충돌 감지: ${conflict.fileName} (서버 시간 ${conflict.remoteServerModifiedTime} > 로컬 캐시 ${conflict.expectedServerModifiedTime})`
    );
    this.name = 'DropboxConflictError';
    this.conflict = conflict;
  }
}

export interface DropboxWriteScrivxOptions {
  createBackup?: boolean;
  expectedServerModifiedTime?: string | null;
  forceOverwrite?: boolean;
}

export interface DropboxWriteDocOptions {
  expectedServerModifiedTimes?: {
    content?: string | null;
    synopsis?: string | null;
    notes?: string | null;
  };
  forceOverwrite?: boolean;
}

export interface DropboxReadDocResult extends RawScrivenerDocFiles {
  serverModifiedTimes?: {
    content: string | null;
    synopsis: string | null;
    notes: string | null;
  };
}

/**
 * Step 8 Section 3: Path-based Dropbox Storage Provider (`DropboxStorageProvider`)
 * Implements all methods of `StorageProvider` directly over Dropbox HTTP API v2 endpoints:
 * - `listProjects`: `https://api.dropboxapi.com/2/files/list_folder`
 * - `readScrivx`, `readDoc`: `https://content.dropboxapi.com/2/files/download` + `dropbox-api-result` `server_modified`
 * - `writeScrivx`, `writeDoc`: `https://api.dropboxapi.com/2/files/get_metadata` Smart Conflict Guard,
 *   `https://api.dropboxapi.com/2/files/copy_v2` `_backup_scrivx` rolling backup,
 *   and `https://content.dropboxapi.com/2/files/upload` (`mode: "overwrite"`).
 * - `deleteDoc`: `https://api.dropboxapi.com/2/files/delete_v2`
 */
export class DropboxStorageProvider implements StorageProvider {
  readonly kind = 'dropbox' as const;

  private readonly client: DropboxApiClient;
  private mapping: DropboxProjectMapping | null;
  private readonly cachedServerModifiedByPath = new Map<string, string>();

  constructor(
    client: DropboxApiClient,
    initialMapping: DropboxProjectMapping | null = null
  ) {
    this.client = client;
    this.mapping = initialMapping;
    if (initialMapping) {
      this.seedCacheFromMapping(initialMapping);
    }
  }

  private seedCacheFromMapping(mapping: DropboxProjectMapping): void {
    if (mapping.scrivxPath && mapping.scrivxModifiedTime) {
      this.cachedServerModifiedByPath.set(
        mapping.scrivxPath.toLowerCase(),
        mapping.scrivxModifiedTime
      );
    }
    for (const entry of Object.values(mapping.dataFilesByUuid)) {
      if (entry.contentPath && entry.contentModifiedTime) {
        this.cachedServerModifiedByPath.set(
          entry.contentPath.toLowerCase(),
          entry.contentModifiedTime
        );
      }
      if (entry.synopsisPath && entry.synopsisModifiedTime) {
        this.cachedServerModifiedByPath.set(
          entry.synopsisPath.toLowerCase(),
          entry.synopsisModifiedTime
        );
      }
      if (entry.notesPath && entry.notesModifiedTime) {
        this.cachedServerModifiedByPath.set(
          entry.notesPath.toLowerCase(),
          entry.notesModifiedTime
        );
      }
    }
  }

  getMapping(): DropboxProjectMapping | null {
    return this.mapping;
  }

  setMapping(mapping: DropboxProjectMapping | null): void {
    this.mapping = mapping;
    if (mapping) {
      this.seedCacheFromMapping(mapping);
    }
  }

  getCachedServerModifiedTime(path: string): string | null {
    return (
      this.cachedServerModifiedByPath.get(
        normalizeDropboxItemPath(path).toLowerCase()
      ) ?? null
    );
  }

  async listProjects(): Promise<StorageProjectSummary[]> {
    const folders = await this.client.listScrivProjects();
    return folders.map((f) => ({
      id: f.id,
      name: f.name,
      root: f.pathDisplay,
      modifiedTime: f.modifiedTime,
      kind: 'dropbox',
    }));
  }

  private async resolveScrivxInfo(projectRoot: string): Promise<{
    rootPath: string;
    projectName: string;
    scrivxPath: string;
    scrivxFileName: string;
  }> {
    const normalizedRoot = normalizeDropboxItemPath(projectRoot);
    if (
      this.mapping &&
      this.mapping.projectRoot.toLowerCase() === normalizedRoot.toLowerCase()
    ) {
      return {
        rootPath: this.mapping.projectRoot,
        projectName: this.mapping.projectName,
        scrivxPath: this.mapping.scrivxPath,
        scrivxFileName: this.mapping.scrivxFileName,
      };
    }

    const entries = await this.client.listFolder(normalizedRoot, {
      recursive: false,
    });
    const scrivxEntry = entries.find(
      (e) => e['.tag'] === 'file' && e.name.toLowerCase().endsWith('.scrivx')
    );

    const folderName = normalizedRoot.split('/').filter(Boolean).pop() || 'Project.scriv';
    if (!scrivxEntry) {
      throw new Error(
        `선택한 Dropbox 폴더(${normalizedRoot}) 내부에서 .scrivx 파일을 찾을 수 없습니다.`
      );
    }

    const scrivxPath =
      scrivxEntry.path_display ||
      scrivxEntry.path_lower ||
      joinDropboxPath(normalizedRoot, scrivxEntry.name);

    return {
      rootPath: normalizedRoot,
      projectName: folderName,
      scrivxPath,
      scrivxFileName: scrivxEntry.name,
    };
  }

  async readScrivx(projectRoot: string): Promise<{
    xmlContent: string;
    fileName: string;
    modifiedTime?: string;
  }> {
    const info = await this.resolveScrivxInfo(projectRoot);
    const downloaded = await this.client.downloadFileWithMetadata(
      info.scrivxPath
    );
    const serverModified = downloaded.serverModified ?? undefined;
    if (serverModified) {
      this.cachedServerModifiedByPath.set(
        info.scrivxPath.toLowerCase(),
        serverModified
      );
    }

    return {
      xmlContent: downloaded.content,
      fileName: info.scrivxFileName,
      modifiedTime: serverModified,
    };
  }

  async writeScrivx(
    projectRoot: string,
    xmlContent: string,
    options?: DropboxWriteScrivxOptions
  ): Promise<{
    modifiedTime?: string;
    backupFileName?: string | null;
  }> {
    const info = await this.resolveScrivxInfo(projectRoot);
    const expectedTime =
      options?.expectedServerModifiedTime !== undefined
        ? options.expectedServerModifiedTime
        : this.getCachedServerModifiedTime(info.scrivxPath);

    if (!options?.forceOverwrite) {
      const remoteMeta = await this.client.getMetadataOrNull(info.scrivxPath);
      if (
        remoteMeta?.server_modified &&
        expectedTime &&
        isRemoteModifiedNewer(remoteMeta.server_modified, expectedTime)
      ) {
        throw new DropboxConflictError({
          key: '__scrivx__',
          kind: 'scrivx',
          fileId: info.scrivxPath,
          fileName: info.scrivxFileName,
          itemTitle: `${info.projectName} 바인더 구조 (.scrivx)`,
          localModifiedTime: new Date().toISOString(),
          expectedServerModifiedTime: expectedTime,
          remoteServerModifiedTime: remoteMeta.server_modified,
          provider: 'dropbox',
        });
      }
    }

    let backupFileName: string | null = null;
    if (options?.createBackup !== false) {
      const effectiveMapping: DropboxProjectMapping = this.mapping ?? {
        projectRoot: info.rootPath,
        projectName: info.projectName,
        scrivxPath: info.scrivxPath,
        scrivxFileName: info.scrivxFileName,
        scrivxModifiedTime: expectedTime ?? new Date().toISOString(),
        filesFolderPath: joinDropboxPath(info.rootPath, 'Files'),
        dataFolderPath: joinDropboxPath(info.rootPath, 'Files', 'Data'),
        backupFolderPath: joinDropboxPath(
          info.rootPath,
          SCRIVX_BACKUP_FOLDER_NAME
        ),
        dataFilesByUuid: {},
      };
      const backupRes = await backupDropboxScrivxBeforeUpdate(
        this.client,
        effectiveMapping
      );
      backupFileName = backupRes.backupFile.name;
    }

    const updated = await this.client.uploadFileText(
      info.scrivxPath,
      xmlContent
    );
    const serverModified = updated.server_modified ?? undefined;

    if (serverModified) {
      this.cachedServerModifiedByPath.set(
        info.scrivxPath.toLowerCase(),
        serverModified
      );
      if (this.mapping) {
        this.mapping = {
          ...this.mapping,
          scrivxModifiedTime: serverModified,
        };
      }
    }

    return {
      modifiedTime: serverModified,
      backupFileName,
    };
  }

  async readDoc(
    projectRoot: string,
    uuid: string
  ): Promise<DropboxReadDocResult> {
    const upperUuid = assertSafeScrivenerUuid(uuid);
    const normalizedRoot = normalizeDropboxItemPath(projectRoot);
    const uuidFolderPath = joinDropboxPath(
      normalizedRoot,
      'Files',
      'Data',
      upperUuid
    );

    const contentPath = joinDropboxPath(uuidFolderPath, 'content.rtf');
    const synopsisPath = joinDropboxPath(uuidFolderPath, 'synopsis.txt');
    const notesPath = joinDropboxPath(uuidFolderPath, 'notes.rtf');

    const [contentRes, synopsisRes, notesRes] = await Promise.all([
      this.client.downloadOptionalFileWithMetadata(contentPath),
      this.client.downloadOptionalFileWithMetadata(synopsisPath),
      this.client.downloadOptionalFileWithMetadata(notesPath),
    ]);

    if (contentRes?.serverModified) {
      this.cachedServerModifiedByPath.set(
        contentPath.toLowerCase(),
        contentRes.serverModified
      );
    }
    if (synopsisRes?.serverModified) {
      this.cachedServerModifiedByPath.set(
        synopsisPath.toLowerCase(),
        synopsisRes.serverModified
      );
    }
    if (notesRes?.serverModified) {
      this.cachedServerModifiedByPath.set(
        notesPath.toLowerCase(),
        notesRes.serverModified
      );
    }

    return {
      contentRtf: contentRes?.content ?? '',
      synopsisTxt: synopsisRes?.content ?? '',
      notesRtf: notesRes?.content ?? '',
      serverModifiedTimes: {
        content: contentRes?.serverModified ?? null,
        synopsis: synopsisRes?.serverModified ?? null,
        notes: notesRes?.serverModified ?? null,
      },
    };
  }

  async writeDoc(
    projectRoot: string,
    uuid: string,
    data: Partial<RawScrivenerDocFiles>,
    options?: DropboxWriteDocOptions
  ): Promise<{ modifiedTime?: string }> {
    const upperUuid = assertSafeScrivenerUuid(uuid);
    const normalizedRoot = normalizeDropboxItemPath(projectRoot);
    const uuidFolderPath = joinDropboxPath(
      normalizedRoot,
      'Files',
      'Data',
      upperUuid
    );

    let latestModifiedTime: string | undefined;

    const specs: Array<{
      kind: 'content' | 'synopsis' | 'notes';
      fileName: string;
      path: string;
      body: string | undefined;
      expectedTime?: string | null;
    }> = [
      {
        kind: 'content',
        fileName: 'content.rtf',
        path: joinDropboxPath(uuidFolderPath, 'content.rtf'),
        body: data.contentRtf,
        expectedTime: options?.expectedServerModifiedTimes?.content,
      },
      {
        kind: 'synopsis',
        fileName: 'synopsis.txt',
        path: joinDropboxPath(uuidFolderPath, 'synopsis.txt'),
        body: data.synopsisTxt,
        expectedTime: options?.expectedServerModifiedTimes?.synopsis,
      },
      {
        kind: 'notes',
        fileName: 'notes.rtf',
        path: joinDropboxPath(uuidFolderPath, 'notes.rtf'),
        body: data.notesRtf,
        expectedTime: options?.expectedServerModifiedTimes?.notes,
      },
    ];

    for (const spec of specs) {
      if (spec.body === undefined) continue;

      const expected =
        spec.expectedTime !== undefined
          ? spec.expectedTime
          : this.getCachedServerModifiedTime(spec.path);

      if (!options?.forceOverwrite) {
        const remoteMeta = await this.client.getMetadataOrNull(spec.path);
        if (
          remoteMeta?.server_modified &&
          expected &&
          isRemoteModifiedNewer(remoteMeta.server_modified, expected)
        ) {
          throw new DropboxConflictError({
            key: `${upperUuid}:${spec.kind}`,
            kind: spec.kind,
            uuid: upperUuid,
            fileId: spec.path,
            fileName: spec.fileName,
            itemTitle: `${upperUuid} (${spec.fileName})`,
            localModifiedTime: new Date().toISOString(),
            expectedServerModifiedTime: expected,
            remoteServerModifiedTime: remoteMeta.server_modified,
            provider: 'dropbox',
          });
        }
      }

      const uploaded = await this.client.uploadFileText(spec.path, spec.body);
      if (uploaded.server_modified) {
        latestModifiedTime = uploaded.server_modified;
        this.cachedServerModifiedByPath.set(
          spec.path.toLowerCase(),
          uploaded.server_modified
        );
      }
    }

    return { modifiedTime: latestModifiedTime };
  }

  async deleteDoc(projectRoot: string, uuid: string): Promise<void> {
    const upperUuid = assertSafeScrivenerUuid(uuid);
    const normalizedRoot = normalizeDropboxItemPath(projectRoot);
    const uuidFolderPath = joinDropboxPath(
      normalizedRoot,
      'Files',
      'Data',
      upperUuid
    );
    await this.client.deletePath(uuidFolderPath);
  }
}
