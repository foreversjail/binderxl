import { RawScrivenerDocFiles } from '../../data/mockScrivenerProject';
import { DriveProjectMapping } from '../../types/scrivener';
import {
  backupScrivxBeforeUpdate,
  buildDriveProjectMapping,
  DRIVE_FOLDER_MIME,
  GoogleDriveApiClient,
} from '../drive/googleDriveApi';
import { assertSafeScrivenerUuid } from '../scrivener';
import { StorageProjectSummary, StorageProvider } from './types';

/**
 * Step 7 Section 2.2: `GoogleDriveStorageProvider`
 * Implements `StorageProvider` over Google Drive REST API v3 & Drive project ID mapping.
 */
export class GoogleDriveStorageProvider implements StorageProvider {
  public readonly kind = 'gdrive' as const;
  private readonly client: GoogleDriveApiClient;
  private mappings = new Map<string, DriveProjectMapping>();

  constructor(
    client: GoogleDriveApiClient,
    initialMapping?: DriveProjectMapping | null
  ) {
    this.client = client;
    if (initialMapping) {
      this.mappings.set(initialMapping.projectFolderId, initialMapping);
    }
  }

  public setMapping(mapping: DriveProjectMapping): void {
    this.mappings.set(mapping.projectFolderId, mapping);
  }

  public getMapping(projectRoot: string): DriveProjectMapping | undefined {
    return this.mappings.get(projectRoot);
  }

  private async ensureMapping(projectRoot: string): Promise<DriveProjectMapping> {
    const cached = this.mappings.get(projectRoot);
    if (cached) return cached;

    const meta = await this.client.getFileMetadata(projectRoot);
    const built = await buildDriveProjectMapping(this.client, {
      id: meta.id,
      name: meta.name,
    });
    this.mappings.set(projectRoot, built);
    return built;
  }

  async listProjects(): Promise<StorageProjectSummary[]> {
    const folders = await this.client.listScrivProjects();
    return folders.map((f) => ({
      id: f.id,
      name: f.name,
      root: f.id,
      modifiedTime: f.modifiedTime,
      kind: 'gdrive',
    }));
  }

  async readScrivx(projectRoot: string): Promise<{
    xmlContent: string;
    fileName: string;
    modifiedTime?: string;
  }> {
    const mapping = await this.ensureMapping(projectRoot);
    const [meta, xmlContent] = await Promise.all([
      this.client.getFileMetadata(mapping.scrivxFileId),
      this.client.downloadFileText(mapping.scrivxFileId),
    ]);
    mapping.scrivxModifiedTime = meta.modifiedTime;
    return {
      xmlContent,
      fileName: mapping.scrivxFileName,
      modifiedTime: meta.modifiedTime,
    };
  }

  async writeScrivx(
    projectRoot: string,
    xmlContent: string,
    options?: { createBackup?: boolean }
  ): Promise<{ modifiedTime?: string; backupFileName?: string | null }> {
    let mapping = await this.ensureMapping(projectRoot);
    let backupFileName: string | null = null;

    if (options?.createBackup !== false) {
      const backupRes = await backupScrivxBeforeUpdate(this.client, mapping);
      backupFileName = backupRes.backupFile.name;
      mapping = {
        ...mapping,
        backupFolderId: backupRes.backupFolderId,
      };
    }

    const updated = await this.client.updateFileContent(
      mapping.scrivxFileId,
      xmlContent,
      'application/xml'
    );

    mapping = {
      ...mapping,
      scrivxModifiedTime: updated.modifiedTime,
    };
    this.mappings.set(projectRoot, mapping);

    return {
      modifiedTime: updated.modifiedTime,
      backupFileName,
    };
  }

  async readDoc(
    projectRoot: string,
    uuid: string
  ): Promise<RawScrivenerDocFiles> {
    const upperUuid = assertSafeScrivenerUuid(uuid);
    const mapping = await this.ensureMapping(projectRoot);
    const entry = mapping.dataFoldersByUuid[upperUuid];
    if (!entry) {
      return { contentRtf: '', synopsisTxt: '', notesRtf: '' };
    }

    const [contentRtf, synopsisTxt, notesRtf] = await Promise.all([
      entry.contentFileId
        ? this.client.downloadFileText(entry.contentFileId)
        : Promise.resolve(''),
      entry.synopsisFileId
        ? this.client.downloadFileText(entry.synopsisFileId)
        : Promise.resolve(''),
      entry.notesFileId
        ? this.client.downloadFileText(entry.notesFileId)
        : Promise.resolve(''),
    ]);

    return { contentRtf, synopsisTxt, notesRtf };
  }

  async writeDoc(
    projectRoot: string,
    uuid: string,
    data: Partial<RawScrivenerDocFiles>
  ): Promise<{ modifiedTime?: string }> {
    const upperUuid = assertSafeScrivenerUuid(uuid);
    const mapping = await this.ensureMapping(projectRoot);
    let entry = mapping.dataFoldersByUuid[upperUuid];

    if (!entry) {
      const createdFolder = await this.client.createFolder(
        upperUuid,
        mapping.dataFolderId
      );
      entry = {
        uuid: upperUuid,
        uuidFolderId: createdFolder.id,
      };
      mapping.dataFoldersByUuid[upperUuid] = entry;
    }

    let latestModTime: string | undefined;

    if (data.contentRtf !== undefined) {
      if (entry.contentFileId) {
        const res = await this.client.updateFileContent(
          entry.contentFileId,
          data.contentRtf,
          'application/rtf'
        );
        entry.contentModifiedTime = res.modifiedTime;
        latestModTime = res.modifiedTime;
      } else {
        const res = await this.client.createMultipartFile({
          name: 'content.rtf',
          parentId: entry.uuidFolderId,
          mimeType: 'application/rtf',
          content: data.contentRtf,
        });
        entry.contentFileId = res.id;
        entry.contentModifiedTime = res.modifiedTime;
        latestModTime = res.modifiedTime;
      }
    }

    if (data.synopsisTxt !== undefined) {
      if (entry.synopsisFileId) {
        const res = await this.client.updateFileContent(
          entry.synopsisFileId,
          data.synopsisTxt,
          'text/plain'
        );
        entry.synopsisModifiedTime = res.modifiedTime;
        latestModTime = res.modifiedTime;
      } else {
        const res = await this.client.createMultipartFile({
          name: 'synopsis.txt',
          parentId: entry.uuidFolderId,
          mimeType: 'text/plain',
          content: data.synopsisTxt,
        });
        entry.synopsisFileId = res.id;
        entry.synopsisModifiedTime = res.modifiedTime;
        latestModTime = res.modifiedTime;
      }
    }

    if (data.notesRtf !== undefined) {
      if (entry.notesFileId) {
        const res = await this.client.updateFileContent(
          entry.notesFileId,
          data.notesRtf,
          'application/rtf'
        );
        entry.notesModifiedTime = res.modifiedTime;
        latestModTime = res.modifiedTime;
      } else {
        const res = await this.client.createMultipartFile({
          name: 'notes.rtf',
          parentId: entry.uuidFolderId,
          mimeType: 'application/rtf',
          content: data.notesRtf,
        });
        entry.notesFileId = res.id;
        entry.notesModifiedTime = res.modifiedTime;
        latestModTime = res.modifiedTime;
      }
    }

    return { modifiedTime: latestModTime };
  }

  async deleteDoc(projectRoot: string, uuid: string): Promise<void> {
    const upperUuid = assertSafeScrivenerUuid(uuid);
    const mapping = await this.ensureMapping(projectRoot);
    const entry = mapping.dataFoldersByUuid[upperUuid];

    if (entry?.uuidFolderId) {
      await this.client.deleteFile(entry.uuidFolderId);
      delete mapping.dataFoldersByUuid[upperUuid];
      return;
    }

    // Fallback lookup in Files/Data if mapping entry was not cached
    const children = await this.client.listChildren(mapping.dataFolderId);
    const folder = children.find(
      (c) =>
        c.mimeType === DRIVE_FOLDER_MIME && c.name.toUpperCase() === upperUuid
    );
    if (folder) {
      await this.client.deleteFile(folder.id);
    }
  }
}
