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

export type InlineFormatMark = 'bold' | 'italic' | 'underline';

export interface InlineFormatSpan {
  from: number;
  to: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface DocumentData {
  uuid: string;
  content: string;
  contentFormats?: InlineFormatSpan[];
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

export type StorageBackendKind = 'gdrive' | 'dropbox' | 'local';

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

export interface DropboxAccountStatus {
  connected: boolean;
  isOnline: boolean;
  email: string | null;
  accountId: string | null;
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

export interface DropboxScrivFolderSummary {
  id: string;
  name: string;
  pathLower: string;
  pathDisplay: string;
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

export interface DropboxDocFileEntry {
  uuid: string;
  uuidFolderPath: string;
  contentPath?: string;
  contentModifiedTime?: string;
  synopsisPath?: string;
  synopsisModifiedTime?: string;
  notesPath?: string;
  notesModifiedTime?: string;
}

export interface DropboxProjectMapping {
  projectRoot: string;
  projectName: string;
  scrivxPath: string;
  scrivxFileName: string;
  scrivxModifiedTime: string;
  filesFolderPath: string;
  dataFolderPath: string;
  backupFolderPath: string;
  dataFilesByUuid: Record<string, DropboxDocFileEntry>;
}

export type SyncItemKind = 'scrivx' | 'content' | 'synopsis' | 'notes';

export interface SyncItemRecord {
  key: string; // '__scrivx__' | `${uuid}:content` | `${uuid}:synopsis` | `${uuid}:notes`
  kind: SyncItemKind;
  uuid?: string;
  fileId?: string; // Google Drive fileId or Dropbox path
  serverModifiedTime: string | null;
  localModifiedTime: string | null;
  dirty: boolean;
  requiresBackup?: boolean;
}

export interface SyncConflictInfo {
  key: string;
  kind: SyncItemKind;
  uuid?: string;
  fileId: string; // Google Drive fileId or Dropbox path
  fileName: string;
  itemTitle: string;
  localModifiedTime: string;
  expectedServerModifiedTime: string;
  remoteServerModifiedTime: string;
  provider?: 'gdrive' | 'dropbox';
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
  | 'source-han-serif-kr'
  | 'inter'
  | 'open-sans'
  | 'lora'
  | 'merriweather'
  | 'libre-baskerville'
  | 'eb-garamond';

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
export type LanguagePreference = AppLocale;

export interface NavigatorLocaleSource {
  language?: string;
  languages?: readonly string[];
}

/**
 * Resolves the device/OS primary language:
 * - If the user's primary device language starts with `'ko'` (e.g. `'ko'`, `'ko-KR'`, `'ko_KR'`),
 *   returns `'ko'` (Korean).
 * - For ALL other device languages (`'en-US'`, `'ja-JP'`, `'zh-CN'`, `'fr-FR'`, etc.),
 *   returns `'en'` (English).
 */
export function detectDeviceLocale(
  nav?: NavigatorLocaleSource | null
): AppLocale {
  const source =
    nav !== undefined
      ? nav
      : typeof navigator !== 'undefined'
        ? navigator
        : null;

  let primary = '';

  if (source?.languages && source.languages.length > 0) {
    const firstValid = source.languages.find(
      (tag) => typeof tag === 'string' && tag.trim().length > 0
    );
    if (firstValid) {
      primary = firstValid.trim();
    }
  }

  if (!primary && typeof source?.language === 'string' && source.language.trim()) {
    primary = source.language.trim();
  }

  if (!primary && nav === undefined && !source && typeof Intl !== 'undefined') {
    try {
      const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;
      if (intlLocale) {
        primary = intlLocale.trim();
      }
    } catch {
      // Ignore Intl resolution fallback errors
    }
  }

  if (/^ko(?:$|[-_])/i.test(primary)) {
    return 'ko';
  }
  return 'en';
}

export function normalizeLanguagePreference(
  value: unknown,
  nav?: NavigatorLocaleSource | null
): LanguagePreference {
  if (value === 'ko' || value === 'en') {
    return value;
  }
  return detectDeviceLocale(nav);
}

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
export type SplitDirection = 'vertical' | 'horizontal';
export type SplitPaneSlot = 'primary' | 'secondary';
