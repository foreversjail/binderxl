import { RawScrivenerDocFiles } from '../../data/mockScrivenerProject';
import { BinderItem, DocumentData } from '../../types/scrivener';
import { formatBackupTimestamp } from '../drive/googleDriveApi';
import { decodeRtfToPlainText, parseScrivx } from '../scrivener';
import { loadRecentLocalProjects } from './recentLocalProjects';
import { StorageProjectSummary, StorageProvider } from './types';

const MAX_LOCAL_SCRIVX_BACKUPS = 5;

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
 * Low-level local filesystem adapter so `LocalFileSystemStorageProvider` runs natively
 * over `@tauri-apps/plugin-fs` + `@tauri-apps/plugin-dialog` on Windows/Android AND
 * supports deterministic virtual disk testing in Vitest.
 */
export interface LocalFsBackend {
  pickDirectory(title?: string): Promise<string | null>;
  readDir(dirPath: string): Promise<LocalDirEntry[]>;
  readTextFile(filePath: string): Promise<string>;
  writeTextFile(filePath: string, content: string): Promise<void>;
  mkdir(dirPath: string, recursive?: boolean): Promise<void>;
  remove(targetPath: string, recursive?: boolean): Promise<void>;
  exists(targetPath: string): Promise<boolean>;
  stat(targetPath: string): Promise<LocalFileStat>;
}

/**
 * Converts Android SAF ExternalStorage Document URIs (e.g.
 * `content://com.android.externalstorage.documents/document/primary%3ADocuments%2FMyBook.scriv%2FMyBook.scrivx`)
 * or `file://` URIs into standard POSIX paths (`/storage/emulated/0/Documents/MyBook.scriv/MyBook.scrivx`).
 */
export function normalizePickedAndroidPath(picked: string): string {
  const trimmed = picked.trim();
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

export function joinFsPath(base: string, ...segments: string[]): string {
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
  const normalized = targetPath.replace(/[\\/]+$/, '');
  const idx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  return idx === -1 ? normalized : normalized.slice(idx + 1);
}

export function dirnameFsPath(targetPath: string): string {
  const normalized = targetPath.replace(/[\\/]+$/, '');
  const idx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  return idx === -1 ? '' : normalized.slice(0, idx);
}

/**
 * Default production Tauri v2 FileSystem & Native Dialog Backend
 * Uses `@tauri-apps/plugin-dialog` (`open({ directory: true, recursive: true })` on desktop,
 * with automatic fallback to `.scrivx` file picker on Android where `directory: true` throws `FolderPickerNotImplemented`)
 * and `@tauri-apps/plugin-fs` (`readDir`, `readTextFile`, `writeTextFile`, `mkdir`, `remove`, `exists`, `stat`).
 */
export class TauriPluginFsBackend implements LocalFsBackend {
  async pickDirectory(
    title = '기기 내 Scrivener (.scriv) 프로젝트 폴더 선택'
  ): Promise<string | null> {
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
      return raw ? normalizePickedAndroidPath(raw) : null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/cancelled|canceled/i.test(msg)) {
        return null;
      }
      // On Android, tauri-plugin-dialog throws FolderPickerNotImplemented when directory: true.
      // Automatically fall back to picking the inner .scrivx file, which validateProjectFolder resolves to its parent .scriv folder.
      if (/folder picker|not implemented|directory/i.test(msg)) {
        try {
          const pickedFile = await open({
            directory: false,
            multiple: false,
            title: '.scriv 폴더 안의 .scrivx 파일을 선택해 주세요',
          });
          if (!pickedFile) return null;
          const rawFile = Array.isArray(pickedFile)
            ? pickedFile[0] ?? null
            : pickedFile;
          return rawFile ? normalizePickedAndroidPath(rawFile) : null;
        } catch (innerErr) {
          const innerMsg =
            innerErr instanceof Error ? innerErr.message : String(innerErr);
          if (/cancelled|canceled/i.test(innerMsg)) {
            return null;
          }
          throw innerErr;
        }
      }
      throw err;
    }
  }

  async readDir(dirPath: string): Promise<LocalDirEntry[]> {
    const { readDir } = await import('@tauri-apps/plugin-fs');
    const entries = await readDir(dirPath);
    return entries.map((e) => ({
      name: e.name,
      isDirectory: Boolean(e.isDirectory),
      isFile: Boolean(e.isFile),
    }));
  }

  async readTextFile(filePath: string): Promise<string> {
    const { readTextFile } = await import('@tauri-apps/plugin-fs');
    return readTextFile(filePath);
  }

  async writeTextFile(filePath: string, content: string): Promise<void> {
    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    await writeTextFile(filePath, content);
  }

  async mkdir(dirPath: string, recursive = true): Promise<void> {
    const { mkdir } = await import('@tauri-apps/plugin-fs');
    await mkdir(dirPath, { recursive });
  }

  async remove(targetPath: string, recursive = false): Promise<void> {
    const { remove } = await import('@tauri-apps/plugin-fs');
    await remove(targetPath, { recursive });
  }

  async exists(targetPath: string): Promise<boolean> {
    const { exists } = await import('@tauri-apps/plugin-fs');
    return exists(targetPath);
  }

  async stat(targetPath: string): Promise<LocalFileStat> {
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
    const parts = normDir.split('/');
    let cur = '';
    for (const part of parts) {
      if (!part && cur === '') {
        cur = '';
        continue;
      }
      cur = cur ? `${cur}/${part}` : part;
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
 * Directly reads & writes `.scriv` folders on Android internal storage (SAF / local paths)
 * and Windows local disks via `@tauri-apps/plugin-fs` + `@tauri-apps/plugin-dialog`.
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
   * Opens the native folder picker (`open({ directory: true })`), resolves `.scriv` root
   * even if the user selected the inner `.scrivx` file, and validates that a `.scrivx` blueprint exists.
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
    let projectRoot = normalizePickedAndroidPath(selectedPath).replace(
      /[\\/]+$/,
      ''
    );

    if (projectRoot.toLowerCase().endsWith('.scrivx')) {
      projectRoot = dirnameFsPath(projectRoot);
    }

    const exists = await this.backend.exists(projectRoot);
    if (!exists) {
      throw new Error(`선택한 로컬 폴더에 접근할 수 없습니다: ${projectRoot}`);
    }

    const entries = await this.backend.readDir(projectRoot);
    const scrivxEntry = entries.find(
      (e) => e.isFile && e.name.toLowerCase().endsWith('.scrivx')
    );

    if (!scrivxEntry) {
      throw new Error(
        '선택한 폴더 내부에 유효한 Scrivener(.scrivx) 파일이 존재하지 않습니다.'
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
    const uuidDir = joinFsPath(
      projectRoot,
      'Files',
      'Data',
      uuid.toUpperCase()
    );
    const dirExists = await this.backend.exists(uuidDir);
    if (!dirExists) {
      return { contentRtf: '', synopsisTxt: '', notesRtf: '' };
    }

    const readOptional = async (name: string): Promise<string> => {
      const target = joinFsPath(uuidDir, name);
      if (!(await this.backend.exists(target))) return '';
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
    const uuidDir = joinFsPath(
      projectRoot,
      'Files',
      'Data',
      uuid.toUpperCase()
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
    const uuidDir = joinFsPath(
      projectRoot,
      'Files',
      'Data',
      uuid.toUpperCase()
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
      result.push(n.uuid.toUpperCase());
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

  await Promise.all(
    allUuids.map(async (uuid) => {
      const raw = await provider.readDoc(validated.projectRoot, uuid);
      rawFiles[uuid] = raw;
      documents[uuid] = {
        uuid,
        content: raw.contentRtf ? decodeRtfToPlainText(raw.contentRtf) : '',
        synopsis: raw.synopsisTxt ?? '',
        notes: raw.notesRtf ? decodeRtfToPlainText(raw.notesRtf) : '',
      };
    })
  );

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
