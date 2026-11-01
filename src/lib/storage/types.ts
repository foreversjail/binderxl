import { RawScrivenerDocFiles } from '../../data/mockScrivenerProject';
import { StorageBackendKind } from '../../types/scrivener';

export interface StorageProjectSummary {
  id: string;
  name: string;
  root: string; // Google Drive folder ID, Dropbox folder path, or local directory path
  modifiedTime: string;
  kind: StorageBackendKind;
}

/**
 * Step 7 & Step 8: Unified Storage Provider Interface (`StorageProvider`)
 * Controls Google Drive (`.scriv` cloud folder), Dropbox (`.scriv` path-based cloud folder),
 * and Local Device File System (`.scriv` disk folder) with identical business logic.
 */
export interface StorageProvider {
  readonly kind: StorageBackendKind;

  /**
   * Returns openable `.scriv` folders or invokes the native folder selector.
   */
  listProjects(): Promise<StorageProjectSummary[]>;

  /**
   * Reads the `.scrivx` XML blueprint text from `projectRoot`.
   */
  readScrivx(projectRoot: string): Promise<{
    xmlContent: string;
    fileName: string;
    modifiedTime?: string;
  }>;

  /**
   * Overwrites the `.scrivx` XML blueprint and creates a rolling backup in `_backup_scrivx/`
   * (retaining the latest 5 backups).
   */
  writeScrivx(
    projectRoot: string,
    xmlContent: string,
    options?: { createBackup?: boolean }
  ): Promise<{
    modifiedTime?: string;
    backupFileName?: string | null;
  }>;

  /**
   * Reads `content.rtf`, `synopsis.txt`, and `notes.rtf` under `Files/Data/[UUID]/`.
   */
  readDoc(projectRoot: string, uuid: string): Promise<RawScrivenerDocFiles>;

  /**
   * Writes `content.rtf`, `synopsis.txt`, and/or `notes.rtf` into `Files/Data/[UUID]/`
   * (creating the UUID directory if it does not exist).
   */
  writeDoc(
    projectRoot: string,
    uuid: string,
    data: Partial<RawScrivenerDocFiles>
  ): Promise<{ modifiedTime?: string }>;

  /**
   * Permanently deletes the `Files/Data/[UUID]/` folder when removed from Trash.
   */
  deleteDoc(projectRoot: string, uuid: string): Promise<void>;
}
