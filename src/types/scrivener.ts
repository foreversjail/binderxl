export type BinderItemType =
  | 'DraftFolder'
  | 'ResearchFolder'
  | 'TrashFolder'
  | 'Folder'
  | 'Text';

export interface BinderItem {
  uuid: string;
  type: BinderItemType;
  title: string;
  created: string;
  modified: string;
  children: BinderItem[];
}

export interface DocumentData {
  uuid: string;
  content: string;
  synopsis: string;
  notes: string;
}

export type SyncState =
  | 'synced'
  | 'syncing'
  | 'pending'
  | 'offline'
  | 'conflict'
  | 'error';

export type StorageBackendKind = 'gdrive' | 'local';

export interface RecentLocalProject {
  path: string;
  name: string;
  scrivxFileName: string;
  lastOpenedAt: string;
}

export interface GoogleDriveAccountStatus {
  connected: boolean;
  isOnline: boolean;
  mode: 'oauth' | 'demo' | 'local';
  email: string | null;
  syncState: SyncState;
  dirtyCount: number;
  lastSyncedAt: string | null;
  errorMessage?: string | null;
}

export interface DriveScrivFolderSummary {
  id: string;
  name: string;
  modifiedTime: string;
}

export interface DriveDocFileEntry {
  uuid: string;
  uuidFolderId: string;
  contentFileId?: string;
  contentModifiedTime?: string;
  synopsisFileId?: string;
  synopsisModifiedTime?: string;
  notesFileId?: string;
  notesModifiedTime?: string;
}

export interface DriveProjectMapping {
  projectFolderId: string;
  projectName: string;
  scrivxFileId: string;
  scrivxFileName: string;
  scrivxModifiedTime: string;
  filesFolderId: string;
  dataFolderId: string;
  backupFolderId?: string;
  dataFoldersByUuid: Record<string, DriveDocFileEntry>;
}

export type SyncItemKind = 'scrivx' | 'content' | 'synopsis' | 'notes';

export interface SyncItemRecord {
  key: string; // '__scrivx__' | `${uuid}:content` | `${uuid}:synopsis` | `${uuid}:notes`
  kind: SyncItemKind;
  uuid?: string;
  fileId?: string;
  serverModifiedTime: string | null;
  localModifiedTime: string | null;
  dirty: boolean;
  requiresBackup?: boolean;
}

export interface SyncConflictInfo {
  key: string;
  kind: SyncItemKind;
  uuid?: string;
  fileId: string;
  fileName: string;
  itemTitle: string;
  localModifiedTime: string;
  expectedServerModifiedTime: string;
  remoteServerModifiedTime: string;
}

export type ConflictResolutionStrategy =
  | 'split-save'
  | 'overwrite-mobile'
  | 'load-cloud';

export type BuiltInFontId =
  | 'pretendard'
  | 'ridibatang'
  | 'nanum-myeongjo'
  | 'noto-sans-kr'
  | 'noto-serif-kr'
  | 'source-han-sans-kr'
  | 'source-han-serif-kr';

export interface FontOption {
  id: string;
  name: string;
  cssFamily: string;
  category: 'sans' | 'serif' | 'custom';
  isCustom?: boolean;
  fileName?: string;
}

export interface CustomFontMeta {
  id: string;
  name: string;
  cssFamily: string;
  fileName: string;
  mimeType: string;
  addedAt: string;
}

export type CounterMode = 'chars' | 'charsNoSpace' | 'words';

export type AppLocale = 'ko' | 'en';
export type LanguagePreference = 'system' | AppLocale;

export interface TypographyThemeConfig {
  // Color settings (HEX)
  backgroundColor: string;
  textColor: string;
  accentColor: string;

  // Typography & Layout settings
  fontId: string;
  fontSize: number; // 12 ~ 32 (step 1px)
  lineHeight: number; // 1.2 ~ 2.5 (step 0.05)
  paragraphSpacing: number; // 0 ~ 40 (step 2px)
  textIndent: number; // 0 ~ 3 (step 0.5em)
  editorPaddingX: number; // 16 ~ 120 (px)
}

export interface ThemeTypographyPreset {
  id: string;
  name: string;
  isBuiltIn: boolean;
  config: TypographyThemeConfig;
  updatedAt?: string;
}

export const DEFAULT_AUTO_SAVE_INTERVAL_SEC = 100;
export const MIN_AUTO_SAVE_INTERVAL_SEC = 1;
export const MAX_AUTO_SAVE_INTERVAL_SEC = 3600;

export function normalizeAutoSaveIntervalSec(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    return DEFAULT_AUTO_SAVE_INTERVAL_SEC;
  }
  const rounded = Math.round(numeric);
  return Math.min(
    MAX_AUTO_SAVE_INTERVAL_SEC,
    Math.max(MIN_AUTO_SAVE_INTERVAL_SEC, rounded)
  );
}

export interface EditorSettings {
  counterMode: CounterMode;
  autoSaveEnabled: boolean;
  autoSaveIntervalSec: number;
  language: LanguagePreference;
}

export type MobilePane = 'library' | 'sheets' | 'editor';
export type DesktopLayoutMode = 'three-pane' | 'two-pane' | 'editor-only';
