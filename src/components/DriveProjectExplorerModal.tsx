import React, { useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import {
  DriveFileMetadata,
  isRealGoogleClientIdConfigured,
  loadSavedGoogleClientId,
  loadSavedGoogleClientSecret,
  saveGoogleOAuthCredentials,
} from '../lib/drive';
import {
  DropboxMetadataEntry,
  isRealDropboxAppKeyConfigured,
  joinDropboxPath,
  loadSavedDropboxAppKey,
  saveDropboxAppKey,
} from '../lib/dropbox';
import { getIntlLocaleTag, useI18n } from '../lib/i18n';
import { DisallowedNonLocalUriError } from '../lib/storage';
import { useScrivStore } from '../store/useScrivStore';
import { DropboxLogoIcon, GoogleDriveLogoIcon } from './LibraryPane';

interface DriveCrumb {
  id: string;
  name: string;
}

interface DropboxCrumb {
  path: string;
  name: string;
}

function formatReadableLocalPath(
  rawPath: string,
  internalStoragePrefix: string
): string {
  if (rawPath.startsWith('saf:///')) {
    return `${internalStoragePrefix} / ${rawPath.slice('saf:///'.length)}`;
  }
  return rawPath;
}

/**
 * Step 7 Section 3 & Section 5: Commercial Two-Card Project Launcher & Switcher Modal
 * Presents two intuitive large cards on first launch or project switch:
 *  1) [Google Drive 연결하기] — One-click built-in PKCE + Deep Link / Loopback OAuth,
 *     auto-discovered `.scriv` list, AND interactive Google Drive Folder Picker
 *  2) [기기 내부의 .scriv 폴더 열기] — Native Folder Picker (Android SAF Tree Picker + Desktop Dialog)
 *     & one-tap recent local projects
 */
export const DriveProjectExplorerModal: React.FC = () => {
  const { locale, t } = useI18n();
  const isOpen = useScrivStore((s) => s.isProjectExplorerOpen);
  const setOpen = useScrivStore((s) => s.setProjectExplorerOpen);
  const storageKind = useScrivStore((s) => s.storageKind);
  const localProjectRoot = useScrivStore((s) => s.localProjectRoot);
  const recentLocalProjects = useScrivStore((s) => s.recentLocalProjects);
  const isOAuthPending = useScrivStore((s) => s.isOAuthPending);
  const oauthPendingProvider = useScrivStore((s) => s.oauthPendingProvider);

  const driveStatus = useScrivStore((s) => s.driveStatus);
  const driveMapping = useScrivStore((s) => s.driveMapping);
  const dropboxStatus = useScrivStore((s) => s.dropboxStatus);
  const dropboxMapping = useScrivStore((s) => s.dropboxMapping);
  const lastBackupScrivxName = useScrivStore((s) => s.lastBackupScrivxName);
  const availableDriveProjects = useScrivStore((s) => s.availableDriveProjects);
  const isLoadingDriveProjects = useScrivStore((s) => s.isLoadingDriveProjects);
  const availableDropboxProjects = useScrivStore(
    (s) => s.availableDropboxProjects
  );
  const isLoadingDropboxProjects = useScrivStore(
    (s) => s.isLoadingDropboxProjects
  );

  const getDriveClient = useScrivStore((s) => s.getDriveClient);
  const getDropboxClient = useScrivStore((s) => s.getDropboxClient);
  const startOneClickGoogleLogin = useScrivStore(
    (s) => s.startOneClickGoogleLogin
  );
  const startOneClickDropboxLogin = useScrivStore(
    (s) => s.startOneClickDropboxLogin
  );
  const setOAuthClientId = useScrivStore((s) => s.setOAuthClientId);
  const setDropboxAppKey = useScrivStore((s) => s.setDropboxAppKey);
  const disconnectGoogleDrive = useScrivStore((s) => s.disconnectGoogleDrive);
  const disconnectDropbox = useScrivStore((s) => s.disconnectDropbox);
  const refreshDriveProjectList = useScrivStore(
    (s) => s.refreshDriveProjectList
  );
  const refreshDropboxProjectList = useScrivStore(
    (s) => s.refreshDropboxProjectList
  );
  const openDriveProject = useScrivStore((s) => s.openDriveProject);
  const openDropboxProject = useScrivStore((s) => s.openDropboxProject);
  const pickAndOpenLocalFolder = useScrivStore((s) => s.pickAndOpenLocalFolder);
  const openLocalFolderByPath = useScrivStore((s) => s.openLocalFolderByPath);
  const removeRecentLocalProjectItem = useScrivStore(
    (s) => s.removeRecentLocalProjectItem
  );

  const [actionError, setActionError] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [isPickingLocal, setIsPickingLocal] = useState(false);
  const [showAuthKeySetup, setShowAuthKeySetup] = useState(false);
  const [authClientIdDraft, setAuthClientIdDraft] = useState('');
  const [authClientSecretDraft, setAuthClientSecretDraft] = useState('');
  const [showDropboxKeySetup, setShowDropboxKeySetup] = useState(false);
  const [dropboxAppKeyDraft, setDropboxAppKeyDraft] = useState('');

  // Interactive Google Drive Folder Picker State
  const [showDriveFolderPicker, setShowDriveFolderPicker] = useState(false);
  const [drivePickerSource, setDrivePickerSource] = useState<
    'my-drive' | 'shared'
  >('my-drive');
  const [driveBreadcrumbs, setDriveBreadcrumbs] = useState<DriveCrumb[]>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [driveSubfolders, setDriveSubfolders] = useState<DriveFileMetadata[]>(
    []
  );
  const [isLoadingSubfolders, setIsLoadingSubfolders] = useState(false);
  const [showNewDriveFolderForm, setShowNewDriveFolderForm] = useState(false);
  const [newDriveFolderName, setNewDriveFolderName] = useState('');
  const [isCreatingDriveFolder, setIsCreatingDriveFolder] = useState(false);

  // Interactive Dropbox Folder Picker State
  const [showDropboxFolderPicker, setShowDropboxFolderPicker] = useState(false);
  const [dropboxBreadcrumbs, setDropboxBreadcrumbs] = useState<DropboxCrumb[]>([
    { path: '', name: 'Dropbox' },
  ]);
  const [dropboxSubfolders, setDropboxSubfolders] = useState<
    DropboxMetadataEntry[]
  >([]);
  const [isLoadingDropboxSubfolders, setIsLoadingDropboxSubfolders] =
    useState(false);
  const [showNewDropboxFolderForm, setShowNewDropboxFolderForm] =
    useState(false);
  const [newDropboxFolderName, setNewDropboxFolderName] = useState('');
  const [isCreatingDropboxFolder, setIsCreatingDropboxFolder] = useState(false);

  if (!isOpen) return null;

  const formatCrumbDisplayName = (crumb: DriveCrumb): string => {
    if (crumb.id === 'root') return t.explorer.myDrive;
    if (crumb.id === 'shared-root') return t.explorer.sharedWithMe;
    return crumb.name;
  };

  const currentDriveCrumb =
    driveBreadcrumbs[driveBreadcrumbs.length - 1] ?? {
      id: 'root',
      name: t.explorer.myDrive,
    };
  const isAtVirtualRoot =
    currentDriveCrumb.id === 'root' || currentDriveCrumb.id === 'shared-root';

  const loadDriveFolderLevel = async (
    targetCrumb: DriveCrumb,
    nextCrumbs: DriveCrumb[],
    source: 'my-drive' | 'shared' = drivePickerSource
  ) => {
    const client = getDriveClient();
    if (!client) {
      setActionError(t.explorer.connectGoogleFirstError);
      return;
    }
    setActionError(null);
    setIsLoadingSubfolders(true);
    setDriveBreadcrumbs(nextCrumbs);
    try {
      const folders =
        source === 'shared' && targetCrumb.id === 'shared-root'
          ? await client.listDriveFolders('root', { sharedWithMe: true })
          : await client.listDriveFolders(targetCrumb.id);
      setDriveSubfolders(folders);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t.explorer.loadFoldersFailedError
      );
    } finally {
      setIsLoadingSubfolders(false);
    }
  };

  const handleToggleDriveFolderPicker = async () => {
    if (showDriveFolderPicker) {
      setShowDriveFolderPicker(false);
      setShowNewDriveFolderForm(false);
      return;
    }
    setShowDriveFolderPicker(true);
    const rootCrumb: DriveCrumb =
      drivePickerSource === 'shared'
        ? { id: 'shared-root', name: t.explorer.sharedWithMe }
        : { id: 'root', name: t.explorer.myDrive };
    await loadDriveFolderLevel(rootCrumb, [rootCrumb], drivePickerSource);
  };

  const handleSwitchDriveSource = async (nextSource: 'my-drive' | 'shared') => {
    setDrivePickerSource(nextSource);
    setShowNewDriveFolderForm(false);
    const rootCrumb: DriveCrumb =
      nextSource === 'shared'
        ? { id: 'shared-root', name: t.explorer.sharedWithMe }
        : { id: 'root', name: t.explorer.myDrive };
    await loadDriveFolderLevel(rootCrumb, [rootCrumb], nextSource);
  };

  const handleEnterDriveSubfolder = async (folder: DriveFileMetadata) => {
    const nextCrumb: DriveCrumb = { id: folder.id, name: folder.name };
    await loadDriveFolderLevel(
      nextCrumb,
      [...driveBreadcrumbs, nextCrumb],
      drivePickerSource
    );
  };

  const handleStepUpDriveFolder = async () => {
    if (driveBreadcrumbs.length <= 1) return;
    const nextCrumbs = driveBreadcrumbs.slice(0, -1);
    const parentCrumb = nextCrumbs[nextCrumbs.length - 1];
    await loadDriveFolderLevel(parentCrumb, nextCrumbs, drivePickerSource);
  };

  const handleCreateDriveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newDriveFolderName.trim();
    if (!trimmed) return;
    const client = getDriveClient();
    if (!client) return;

    const parentId =
      currentDriveCrumb.id === 'shared-root' ? 'root' : currentDriveCrumb.id;

    setActionError(null);
    setIsCreatingDriveFolder(true);
    try {
      const created = await client.createFolder(trimmed, parentId);
      setNewDriveFolderName('');
      setShowNewDriveFolderForm(false);
      const createdCrumb: DriveCrumb = { id: created.id, name: created.name };
      const baseCrumbs =
        currentDriveCrumb.id === 'shared-root'
          ? [{ id: 'root', name: t.explorer.myDrive }]
          : driveBreadcrumbs;
      setDrivePickerSource('my-drive');
      await loadDriveFolderLevel(
        createdCrumb,
        [...baseCrumbs, createdCrumb],
        'my-drive'
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t.explorer.createFolderFailedError
      );
    } finally {
      setIsCreatingDriveFolder(false);
    }
  };

  const openAuthKeySetupForm = () => {
    const currentId = isRealGoogleClientIdConfigured()
      ? loadSavedGoogleClientId()
      : '';
    setAuthClientIdDraft(currentId);
    setAuthClientSecretDraft(loadSavedGoogleClientSecret());
    setShowAuthKeySetup(true);
  };

  const handleOneClickGoogleSignIn = async () => {
    setActionError(null);
    if (!isRealGoogleClientIdConfigured()) {
      openAuthKeySetupForm();
      setActionError(t.explorer.missingBuildAuthKeyNotice);
      return;
    }
    try {
      await startOneClickGoogleLogin();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t.explorer.openOAuthFailedError
      );
    }
  };

  const handleSaveAuthKeysAndLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const trimmedId = authClientIdDraft.trim();
    const trimmedSecret = authClientSecretDraft.trim();
    if (!trimmedId) {
      setActionError(t.explorer.enterClientIdError);
      return;
    }
    saveGoogleOAuthCredentials({
      clientId: trimmedId,
      clientSecret: trimmedSecret,
    });
    setOAuthClientId(trimmedId);
    setShowAuthKeySetup(false);
    try {
      await startOneClickGoogleLogin();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t.explorer.openOAuthFailedError
      );
    }
  };

  const handleCancelOAuthPending = () => {
    setActionError(null);
    useScrivStore.setState({
      isOAuthPending: false,
      oauthPendingProvider: null,
    });
  };

  const currentDropboxCrumb =
    dropboxBreadcrumbs[dropboxBreadcrumbs.length - 1] ?? {
      path: '',
      name: t.explorer.dropboxRoot,
    };
  const isAtDropboxRoot = currentDropboxCrumb.path === '';

  const formatDropboxCrumbName = (crumb: DropboxCrumb): string =>
    crumb.path === '' ? t.explorer.dropboxRoot : crumb.name;

  const loadDropboxFolderLevel = async (
    targetCrumb: DropboxCrumb,
    nextCrumbs: DropboxCrumb[]
  ) => {
    const dbxClient = getDropboxClient();
    if (!dbxClient) {
      setActionError(t.explorer.connectDropboxFirstError);
      return;
    }
    setActionError(null);
    setIsLoadingDropboxSubfolders(true);
    setDropboxBreadcrumbs(nextCrumbs);
    try {
      const folders = await dbxClient.listDropboxFolders(targetCrumb.path);
      setDropboxSubfolders(folders);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t.explorer.loadDropboxFoldersFailedError
      );
    } finally {
      setIsLoadingDropboxSubfolders(false);
    }
  };

  const handleToggleDropboxFolderPicker = async () => {
    if (showDropboxFolderPicker) {
      setShowDropboxFolderPicker(false);
      setShowNewDropboxFolderForm(false);
      return;
    }
    setShowDropboxFolderPicker(true);
    const rootCrumb: DropboxCrumb = { path: '', name: t.explorer.dropboxRoot };
    await loadDropboxFolderLevel(rootCrumb, [rootCrumb]);
  };

  const handleEnterDropboxSubfolder = async (folder: DropboxMetadataEntry) => {
    const folderPath =
      folder.path_display || folder.path_lower || `/${folder.name}`;
    const nextCrumb: DropboxCrumb = {
      path: folderPath,
      name: folder.name,
    };
    await loadDropboxFolderLevel(nextCrumb, [...dropboxBreadcrumbs, nextCrumb]);
  };

  const handleStepUpDropboxFolder = async () => {
    if (dropboxBreadcrumbs.length <= 1) return;
    const nextCrumbs = dropboxBreadcrumbs.slice(0, -1);
    const parentCrumb = nextCrumbs[nextCrumbs.length - 1];
    await loadDropboxFolderLevel(parentCrumb, nextCrumbs);
  };

  const handleCreateDropboxFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newDropboxFolderName.trim();
    if (!trimmed) return;
    const dbxClient = getDropboxClient();
    if (!dbxClient) return;

    const fullFolderPath = currentDropboxCrumb.path
      ? joinDropboxPath(currentDropboxCrumb.path, trimmed)
      : `/${trimmed}`;

    setActionError(null);
    setIsCreatingDropboxFolder(true);
    try {
      const created = await dbxClient.createFolder(fullFolderPath);
      setNewDropboxFolderName('');
      setShowNewDropboxFolderForm(false);
      const createdCrumb: DropboxCrumb = {
        path: created.path_display || created.path_lower || fullFolderPath,
        name: created.name,
      };
      await loadDropboxFolderLevel(createdCrumb, [
        ...dropboxBreadcrumbs,
        createdCrumb,
      ]);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t.explorer.createDropboxFolderFailedError
      );
    } finally {
      setIsCreatingDropboxFolder(false);
    }
  };

  const openDropboxKeySetupForm = () => {
    const currentKey = isRealDropboxAppKeyConfigured()
      ? loadSavedDropboxAppKey()
      : '';
    setDropboxAppKeyDraft(currentKey);
    setShowDropboxKeySetup(true);
  };

  const handleOneClickDropboxSignIn = async () => {
    setActionError(null);
    if (!isRealDropboxAppKeyConfigured()) {
      openDropboxKeySetupForm();
      setActionError(t.explorer.missingDropboxAppKeyNotice);
      return;
    }
    try {
      await startOneClickDropboxLogin();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t.explorer.openDropboxOAuthFailedError
      );
    }
  };

  const handleSaveDropboxKeyAndLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const trimmedKey = dropboxAppKeyDraft.trim();
    if (!trimmedKey) {
      setActionError(t.explorer.enterDropboxAppKeyError);
      return;
    }
    saveDropboxAppKey(trimmedKey);
    setDropboxAppKey(trimmedKey);
    setShowDropboxKeySetup(false);
    try {
      await startOneClickDropboxLogin({ appKeyOverride: trimmedKey });
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t.explorer.openDropboxOAuthFailedError
      );
    }
  };

  const handleSelectDropboxProject = async (folder: {
    pathDisplay: string;
    name: string;
  }) => {
    setActionError(null);
    setOpeningId(`dbx:${folder.pathDisplay}`);
    try {
      await openDropboxProject(folder);
      setShowDropboxFolderPicker(false);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t.explorer.openCloudProjectFailedError
      );
    } finally {
      setOpeningId(null);
    }
  };

  const handleSelectCloudProject = async (folder: {
    id: string;
    name: string;
  }) => {
    setActionError(null);
    setOpeningId(folder.id);
    try {
      await openDriveProject(folder);
      setShowDriveFolderPicker(false);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t.explorer.openCloudProjectFailedError
      );
    } finally {
      setOpeningId(null);
    }
  };

  const formatLocalOpenError = (err: unknown, fallback: string): string => {
    if (err instanceof DisallowedNonLocalUriError) {
      return err.reason === 'google-drive'
        ? t.explorer.blockedGoogleDriveInLocalError
        : t.explorer.blockedExternalCloudInLocalError;
    }
    return err instanceof Error ? err.message : fallback;
  };

  const handlePickLocalFolder = async () => {
    setActionError(null);
    setIsPickingLocal(true);
    try {
      await pickAndOpenLocalFolder();
    } catch (err) {
      setActionError(
        formatLocalOpenError(err, t.explorer.openLocalFolderFailedError)
      );
    } finally {
      setIsPickingLocal(false);
    }
  };

  const handleReopenRecentLocal = async (path: string) => {
    setActionError(null);
    setOpeningId(path);
    try {
      await openLocalFolderByPath(path);
    } catch (err) {
      setActionError(
        formatLocalOpenError(err, t.explorer.reopenRecentLocalFailedError)
      );
    } finally {
      setOpeningId(null);
    }
  };

  const mappedUuidCount = driveMapping
    ? Object.keys(driveMapping.dataFoldersByUuid).length
    : 0;
  const mappedDropboxUuidCount = dropboxMapping
    ? Object.keys(dropboxMapping.dataFilesByUuid).length
    : 0;
  const visibleError =
    actionError || driveStatus.errorMessage || dropboxStatus.errorMessage;

  return (
    <div
      style={{
        paddingTop: 'max(0.75rem, var(--safe-area-top))',
        paddingLeft: 'var(--safe-area-left)',
        paddingRight: 'var(--safe-area-right)',
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={() => setOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.explorer.dialogAria}
        style={{
          paddingBottom: 'var(--safe-area-bottom)',
        }}
        className="flex max-h-[calc(var(--app-height,100dvh)-1rem)] w-full max-w-5xl flex-col overflow-hidden rounded-t-xl border border-[var(--divider)] bg-[var(--surface-editor)] text-[var(--text-primary)] shadow-2xl sm:max-h-[90vh] sm:rounded-lg sm:!pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--divider)] bg-[var(--surface-sheets)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)] text-[var(--accent)]">
              <FolderSearch className="h-4 w-4" strokeWidth={1.6} />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                {t.explorer.headerTitle}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {t.explorer.headerSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={t.explorer.closeAria}
            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* Scrollable Body: Two Intuitive Large Cards (Step 7 Section 5) */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {visibleError && (
            <div className="rounded-lg bg-rose-500/10 px-4 py-3 text-xs font-medium leading-relaxed text-rose-600 dark:text-rose-400">
              {visibleError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* ==============================================================
                CARD 1: [Google Drive 연결하기]
               ============================================================== */}
            <section
              data-testid="launcher-card-gdrive"
              className={`flex flex-col justify-between rounded-lg border p-4 transition-colors ${
                storageKind === 'gdrive' &&
                (driveStatus.connected || driveMapping)
                  ? 'border-[var(--accent)]/60 bg-[var(--surface-sheets)]'
                  : 'border-[var(--divider)] bg-[var(--surface-sheets)]'
              }`}
            >
              <div className="space-y-4">
                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)]">
                      <GoogleDriveLogoIcon className="h-6 w-6" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        {t.explorer.connectGoogleCardTitle}
                      </h3>
                      <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                        {t.explorer.connectGoogleCardDesc}
                      </p>
                    </div>
                  </div>
                  {storageKind === 'gdrive' && driveStatus.connected && (
                    <span className="shrink-0 rounded-full bg-[var(--selection-bg)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                      {t.explorer.cloudActiveBadge}
                    </span>
                  )}
                </div>

                {/* One-Click PKCE Google Sign-In & Account Status */}
                <div className="space-y-2.5 rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {driveStatus.connected
                          ? driveStatus.email ??
                            t.explorer.googleAccountConnected
                          : t.explorer.googleAccountDisconnected}
                      </p>
                      <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                        {driveStatus.connected
                          ? t.explorer.pkceActiveHint
                          : t.explorer.systemBrowserLoginHint}
                      </p>
                    </div>

                    {driveStatus.connected && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowDriveFolderPicker(false);
                          disconnectGoogleDrive();
                        }}
                        className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-[var(--divider)] bg-[var(--surface-muted)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>{t.common.logout}</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isOAuthPending}
                    onClick={() => void handleOneClickGoogleSignIn()}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white">
                      <GoogleDriveLogoIcon className="h-3.5 w-3.5" />
                    </span>
                    <span>
                      {isOAuthPending && oauthPendingProvider === 'gdrive'
                        ? t.explorer.waitingBrowserAuth
                        : t.explorer.continueWithGoogle}
                    </span>
                  </button>

                  {driveStatus.connected && (
                    <button
                      type="button"
                      data-testid="open-gdrive-folder-picker-btn"
                      onClick={() => void handleToggleDriveFolderPicker()}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--selection-bg)] px-4 text-xs font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]/30 transition-opacity hover:opacity-90"
                    >
                      <FolderOpen className="h-4 w-4 shrink-0" />
                      <span>
                        {showDriveFolderPicker
                          ? t.explorer.closeDriveFolderPicker
                          : t.explorer.openDriveFolderPicker}
                      </span>
                    </button>
                  )}

                  {!driveStatus.connected && !isOAuthPending && (
                    <button
                      type="button"
                      onClick={() => {
                        if (showAuthKeySetup) {
                          setShowAuthKeySetup(false);
                        } else {
                          openAuthKeySetupForm();
                        }
                      }}
                      className="flex min-h-[32px] w-full items-center justify-center gap-1 rounded-lg text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
                    >
                      <KeyRound className="h-3 w-3" />
                      <span>
                        {showAuthKeySetup
                          ? t.explorer.closeAuthKeyInput
                          : t.explorer.openAuthKeyInput}
                      </span>
                    </button>
                  )}

                  {showAuthKeySetup && (
                    <form
                      onSubmit={(e) => void handleSaveAuthKeysAndLogin(e)}
                      className="space-y-2 rounded-lg border border-[var(--divider)] bg-[var(--surface-library)] p-3"
                    >
                      <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        {t.explorer.authKeySetupGuidePrefix}
                        <strong>{t.explorer.authKeySetupGuideStrong}</strong>
                        {t.explorer.authKeySetupGuideSuffix}
                      </p>
                      <input
                        type="text"
                        value={authClientIdDraft}
                        onChange={(e) => setAuthClientIdDraft(e.target.value)}
                        placeholder={t.explorer.clientIdPlaceholder}
                        aria-label={t.explorer.clientIdAria}
                        className="select-text min-h-[40px] w-full rounded-lg bg-[var(--surface-editor)] px-3 text-[11px] text-[var(--text-primary)] outline-none ring-1 ring-[var(--divider)] focus:ring-[var(--accent)]"
                      />
                      <input
                        type="password"
                        value={authClientSecretDraft}
                        onChange={(e) =>
                          setAuthClientSecretDraft(e.target.value)
                        }
                        placeholder={t.explorer.clientSecretPlaceholder}
                        aria-label={t.explorer.clientSecretAria}
                        className="select-text min-h-[40px] w-full rounded-lg bg-[var(--surface-editor)] px-3 text-[11px] text-[var(--text-primary)] outline-none ring-1 ring-[var(--divider)] focus:ring-[var(--accent)]"
                      />
                      <div className="flex gap-2 pt-0.5">
                        <button
                          type="submit"
                          className="flex min-h-[40px] flex-1 items-center justify-center rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-white hover:opacity-90"
                        >
                          {t.explorer.saveAndOpenLoginButton}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowAuthKeySetup(false)}
                          className="flex min-h-[40px] items-center justify-center rounded-lg border border-[var(--divider)] bg-[var(--surface-muted)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--binder-hover)]"
                        >
                          {t.common.cancel}
                        </button>
                      </div>
                    </form>
                  )}

                  {isOAuthPending && oauthPendingProvider === 'gdrive' && (
                    <button
                      type="button"
                      onClick={handleCancelOAuthPending}
                      className="flex min-h-[34px] w-full items-center justify-center rounded-lg text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
                    >
                      {t.explorer.cancelOAuthPendingButton}
                    </button>
                  )}
                </div>

                {/* Interactive Google Drive Folder Picker Panel */}
                {driveStatus.connected && showDriveFolderPicker && (
                  <div
                    data-testid="gdrive-folder-picker-panel"
                    className="space-y-2.5 rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)] p-3"
                  >
                    {/* Source Switcher + New Folder Button */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex rounded-lg border border-[var(--divider)] bg-[var(--surface-muted)] p-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            void handleSwitchDriveSource('my-drive')
                          }
                          className={`min-h-[32px] rounded-md px-2.5 text-[11px] font-semibold transition-colors ${
                            drivePickerSource === 'my-drive'
                              ? 'bg-[var(--surface-editor)] text-[var(--accent)] shadow-sm'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {t.explorer.myDrive}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSwitchDriveSource('shared')}
                          className={`min-h-[32px] rounded-md px-2.5 text-[11px] font-semibold transition-colors ${
                            drivePickerSource === 'shared'
                              ? 'bg-[var(--surface-editor)] text-[var(--accent)] shadow-sm'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {t.explorer.sharedWithMe}
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        {driveBreadcrumbs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => void handleStepUpDriveFolder()}
                            aria-label={t.explorer.stepUpAria}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[var(--divider)] bg-[var(--surface-muted)] px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--binder-hover)]"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                            <span>{t.explorer.stepUpLabel}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setShowNewDriveFolderForm((prev) => !prev)
                          }
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[var(--divider)] bg-[var(--surface-muted)] px-2 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--binder-hover)]"
                        >
                          <FolderPlus className="h-3.5 w-3.5" />
                          <span>{t.common.newFolder}</span>
                        </button>
                      </div>
                    </div>

                    {/* Breadcrumb Trail */}
                    <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--divider-subtle)] bg-[var(--surface-sheets)] px-2.5 py-1.5 text-[11px]">
                      {driveBreadcrumbs.map((crumb, idx) => (
                        <React.Fragment key={`${crumb.id}-${idx}`}>
                          {idx > 0 && (
                            <ChevronRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void loadDriveFolderLevel(
                                crumb,
                                driveBreadcrumbs.slice(0, idx + 1),
                                drivePickerSource
                              )
                            }
                            className={`max-w-[140px] truncate rounded px-1 py-0.5 text-left font-medium ${
                              idx === driveBreadcrumbs.length - 1
                                ? 'font-bold text-[var(--text-primary)]'
                                : 'text-[var(--text-muted)] hover:text-[var(--accent)]'
                            }`}
                          >
                            {formatCrumbDisplayName(crumb)}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>

                    {/* Inline Create New Folder Form */}
                    {showNewDriveFolderForm && (
                      <form
                        onSubmit={(e) => void handleCreateDriveFolder(e)}
                        className="flex gap-1.5"
                      >
                        <input
                          type="text"
                          value={newDriveFolderName}
                          onChange={(e) =>
                            setNewDriveFolderName(e.target.value)
                          }
                          placeholder={t.explorer.newFolderPlaceholder}
                          aria-label={t.explorer.newCloudFolderAria}
                          className="select-text min-h-[38px] min-w-0 flex-1 rounded-lg bg-[var(--surface-library)] px-2.5 text-xs text-[var(--text-primary)] outline-none ring-1 ring-[var(--divider)] focus:ring-[var(--accent)]"
                        />
                        <button
                          type="submit"
                          disabled={
                            isCreatingDriveFolder || !newDriveFolderName.trim()
                          }
                          className="min-h-[38px] shrink-0 rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          {isCreatingDriveFolder
                            ? t.explorer.creatingFolder
                            : t.common.create}
                        </button>
                      </form>
                    )}

                    {/* Folder List (Folder Selection Mode Only) */}
                    {isLoadingSubfolders ? (
                      <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--text-muted)]">
                        <RefreshCw className="h-4 w-4 animate-spin text-[var(--accent)]" />
                        <span>{t.explorer.loadingFolders}</span>
                      </div>
                    ) : driveSubfolders.length === 0 ? (
                      <p className="rounded-lg border border-[var(--divider-subtle)] bg-[var(--surface-sheets)] px-3 py-4 text-center text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {isAtVirtualRoot
                          ? t.explorer.emptyRootFoldersHint
                          : t.explorer.emptySubfoldersHint}
                      </p>
                    ) : (
                      <div className="max-h-48 space-y-1 overflow-y-auto pr-0.5">
                        {driveSubfolders.map((folder) => {
                          const isScrivNamed = folder.name
                            .toLowerCase()
                            .endsWith('.scriv');
                          const isOpening = openingId === folder.id;

                          return (
                            <div
                              key={folder.id}
                              className="flex min-h-[46px] items-center justify-between gap-1.5 rounded-lg border border-[var(--divider)] bg-[var(--surface-library)]/70 px-2.5 py-1.5"
                            >
                              <button
                                type="button"
                                disabled={openingId !== null}
                                onClick={() =>
                                  void handleEnterDriveSubfolder(folder)
                                }
                                className="flex min-h-[38px] min-w-0 flex-1 items-center gap-2 text-left"
                              >
                                <Folder
                                  className={`h-4 w-4 shrink-0 ${
                                    isScrivNamed
                                      ? 'text-[var(--accent)]'
                                      : 'text-[var(--text-muted)]'
                                  }`}
                                />
                                <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                                  {folder.name}
                                </span>
                                <ChevronRight className="ml-auto h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                              </button>

                              <button
                                type="button"
                                data-testid={`select-gdrive-folder-${folder.id}`}
                                disabled={openingId !== null}
                                onClick={() =>
                                  void handleSelectCloudProject({
                                    id: folder.id,
                                    name: folder.name,
                                  })
                                }
                                className="flex min-h-[36px] shrink-0 items-center justify-center rounded-lg bg-[var(--selection-bg)] px-2.5 text-[11px] font-semibold text-[var(--accent)] hover:opacity-90 disabled:opacity-50"
                              >
                                {isOpening ? (
                                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  t.common.select
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Select Current Folder Action */}
                    {!isAtVirtualRoot && (
                      <button
                        type="button"
                        data-testid="confirm-current-gdrive-folder-btn"
                        disabled={openingId !== null}
                        onClick={() =>
                          void handleSelectCloudProject(currentDriveCrumb)
                        }
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-60"
                      >
                        <Check className="h-4 w-4 shrink-0" />
                        <span className="truncate">
                          {t.explorer.selectCurrentFolderButton(
                            formatCrumbDisplayName(currentDriveCrumb)
                          )}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {/* Cloud .scriv Folder List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {t.explorer.cloudScrivListHeading}
                    </span>
                    <button
                      type="button"
                      disabled={!driveStatus.connected || isLoadingDriveProjects}
                      onClick={() => void refreshDriveProjectList()}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs text-[var(--accent)] hover:bg-[var(--selection-bg)] disabled:opacity-40"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${
                          isLoadingDriveProjects ? 'animate-spin' : ''
                        }`}
                      />
                      <span>{t.common.refresh}</span>
                    </button>
                  </div>

                  {!driveStatus.connected ? (
                    <p className="rounded-lg border border-[var(--divider-subtle)] bg-[var(--surface-editor)] px-3.5 py-5 text-center text-xs text-[var(--text-muted)]">
                      {t.explorer.connectToViewScrivHint}
                    </p>
                  ) : availableDriveProjects.length === 0 &&
                    !isLoadingDriveProjects ? (
                    <p className="rounded-lg border border-[var(--divider-subtle)] bg-[var(--surface-editor)] px-3.5 py-5 text-center text-xs text-[var(--text-muted)]">
                      {t.explorer.noAutoScrivFoundHint}
                    </p>
                  ) : (
                    <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                      {availableDriveProjects.map((proj) => {
                        const isCurrent =
                          storageKind === 'gdrive' &&
                          driveMapping?.projectFolderId === proj.id;
                        const isOpening = openingId === proj.id;

                        return (
                          <button
                            key={proj.id}
                            type="button"
                            disabled={openingId !== null}
                            onClick={() => void handleSelectCloudProject(proj)}
                            className={`flex min-h-[52px] w-full items-center justify-between rounded-lg border p-3 text-left transition-all ${
                              isCurrent
                                ? 'border-[var(--accent)] bg-[var(--selection-bg)]'
                                : 'border-[var(--divider)] bg-[var(--surface-editor)] hover:bg-[var(--binder-hover)]'
                            }`}
                          >
                            <span className="min-w-0 flex-1 pr-2">
                              <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                                {proj.name}
                              </span>
                              <span className="mt-0.5 block text-[10px] text-[var(--text-muted)]">
                                {new Date(proj.modifiedTime).toLocaleString(
                                  getIntlLocaleTag(locale)
                                )}
                              </span>
                            </span>
                            {isOpening ? (
                              <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
                            ) : isCurrent ? (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-medium text-white">
                                <Check className="h-3 w-3" />
                                {t.common.opened}
                              </span>
                            ) : (
                              <span className="shrink-0 text-xs font-semibold text-[var(--accent)]">
                                {t.common.open}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* ==============================================================
                CARD 2: [Dropbox 연결하기] (Step 8 Multi-Cloud Storage)
               ============================================================== */}
            <section
              data-testid="launcher-card-dropbox"
              className={`flex flex-col justify-between rounded-lg border p-4 transition-colors ${
                storageKind === 'dropbox' &&
                (dropboxStatus.connected || dropboxMapping)
                  ? 'border-[var(--accent)]/60 bg-[var(--surface-sheets)]'
                  : 'border-[var(--divider)] bg-[var(--surface-sheets)]'
              }`}
            >
              <div className="space-y-4">
                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)]">
                      <DropboxLogoIcon className="h-6 w-6" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        {t.explorer.connectDropboxCardTitle}
                      </h3>
                      <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                        {t.explorer.connectDropboxCardDesc}
                      </p>
                    </div>
                  </div>
                  {storageKind === 'dropbox' && dropboxStatus.connected && (
                    <span className="shrink-0 rounded-full bg-[var(--selection-bg)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                      {t.explorer.dropboxActiveBadge}
                    </span>
                  )}
                </div>

                {/* One-Click PKCE Dropbox Sign-In & Account Status */}
                <div className="space-y-2.5 rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {dropboxStatus.connected
                          ? dropboxStatus.email ??
                            t.explorer.dropboxAccountConnected
                          : t.explorer.dropboxAccountDisconnected}
                      </p>
                      <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                        {dropboxStatus.connected
                          ? t.explorer.pkceActiveHint
                          : t.explorer.systemBrowserLoginHint}
                      </p>
                    </div>

                    {dropboxStatus.connected && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowDropboxFolderPicker(false);
                          disconnectDropbox();
                        }}
                        className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-[var(--divider)] bg-[var(--surface-muted)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>{t.common.logout}</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isOAuthPending}
                    onClick={() => void handleOneClickDropboxSignIn()}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white">
                      <DropboxLogoIcon className="h-3.5 w-3.5" />
                    </span>
                    <span>
                      {isOAuthPending && oauthPendingProvider === 'dropbox'
                        ? t.explorer.waitingBrowserAuth
                        : t.explorer.continueWithDropbox}
                    </span>
                  </button>

                  {dropboxStatus.connected && (
                    <button
                      type="button"
                      data-testid="open-dropbox-folder-picker-btn"
                      onClick={() => void handleToggleDropboxFolderPicker()}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--selection-bg)] px-4 text-xs font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]/30 transition-opacity hover:opacity-90"
                    >
                      <FolderOpen className="h-4 w-4 shrink-0" />
                      <span>
                        {showDropboxFolderPicker
                          ? t.explorer.closeDropboxFolderPicker
                          : t.explorer.openDropboxFolderPicker}
                      </span>
                    </button>
                  )}

                  {!dropboxStatus.connected && !isOAuthPending && (
                    <button
                      type="button"
                      onClick={() => {
                        if (showDropboxKeySetup) {
                          setShowDropboxKeySetup(false);
                        } else {
                          openDropboxKeySetupForm();
                        }
                      }}
                      className="flex min-h-[32px] w-full items-center justify-center gap-1 rounded-lg text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
                    >
                      <KeyRound className="h-3 w-3" />
                      <span>
                        {showDropboxKeySetup
                          ? t.explorer.closeDropboxAppKeyInput
                          : t.explorer.openDropboxAppKeyInput}
                      </span>
                    </button>
                  )}

                  {showDropboxKeySetup && (
                    <form
                      onSubmit={(e) => void handleSaveDropboxKeyAndLogin(e)}
                      className="space-y-2 rounded-lg border border-[var(--divider)] bg-[var(--surface-library)] p-3"
                    >
                      <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        {t.explorer.dropboxAppKeyGuide}
                      </p>
                      <input
                        type="text"
                        value={dropboxAppKeyDraft}
                        onChange={(e) => setDropboxAppKeyDraft(e.target.value)}
                        placeholder={t.explorer.dropboxAppKeyPlaceholder}
                        aria-label={t.explorer.dropboxAppKeyAria}
                        className="select-text min-h-[40px] w-full rounded-lg bg-[var(--surface-editor)] px-3 text-[11px] text-[var(--text-primary)] outline-none ring-1 ring-[var(--divider)] focus:ring-[var(--accent)]"
                      />
                      <div className="flex gap-2 pt-0.5">
                        <button
                          type="submit"
                          className="flex min-h-[40px] flex-1 items-center justify-center rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-white hover:opacity-90"
                        >
                          {t.explorer.saveAndOpenLoginButton}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowDropboxKeySetup(false)}
                          className="flex min-h-[40px] items-center justify-center rounded-lg border border-[var(--divider)] bg-[var(--surface-muted)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--binder-hover)]"
                        >
                          {t.common.cancel}
                        </button>
                      </div>
                    </form>
                  )}

                  {isOAuthPending && oauthPendingProvider === 'dropbox' && (
                    <button
                      type="button"
                      onClick={handleCancelOAuthPending}
                      className="flex min-h-[34px] w-full items-center justify-center rounded-lg text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
                    >
                      {t.explorer.cancelOAuthPendingButton}
                    </button>
                  )}
                </div>

                {/* Interactive Dropbox Folder Picker Panel */}
                {dropboxStatus.connected && showDropboxFolderPicker && (
                  <div
                    data-testid="dropbox-folder-picker-panel"
                    className="space-y-2.5 rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[var(--accent)]">
                        {t.explorer.dropboxRoot}
                      </span>

                      <div className="flex items-center gap-1">
                        {dropboxBreadcrumbs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => void handleStepUpDropboxFolder()}
                            aria-label={t.explorer.stepUpAria}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[var(--divider)] bg-[var(--surface-muted)] px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--binder-hover)]"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                            <span>{t.explorer.stepUpLabel}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setShowNewDropboxFolderForm((prev) => !prev)
                          }
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[var(--divider)] bg-[var(--surface-muted)] px-2 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--binder-hover)]"
                        >
                          <FolderPlus className="h-3.5 w-3.5" />
                          <span>{t.common.newFolder}</span>
                        </button>
                      </div>
                    </div>

                    {/* Breadcrumb Trail */}
                    <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--divider-subtle)] bg-[var(--surface-sheets)] px-2.5 py-1.5 text-[11px]">
                      {dropboxBreadcrumbs.map((crumb, idx) => (
                        <React.Fragment key={`${crumb.path || 'root'}-${idx}`}>
                          {idx > 0 && (
                            <ChevronRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void loadDropboxFolderLevel(
                                crumb,
                                dropboxBreadcrumbs.slice(0, idx + 1)
                              )
                            }
                            className={`max-w-[140px] truncate rounded px-1 py-0.5 text-left font-medium ${
                              idx === dropboxBreadcrumbs.length - 1
                                ? 'font-bold text-[var(--text-primary)]'
                                : 'text-[var(--text-muted)] hover:text-[var(--accent)]'
                            }`}
                          >
                            {formatDropboxCrumbName(crumb)}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>

                    {/* Inline Create New Folder Form */}
                    {showNewDropboxFolderForm && (
                      <form
                        onSubmit={(e) => void handleCreateDropboxFolder(e)}
                        className="flex gap-1.5"
                      >
                        <input
                          type="text"
                          value={newDropboxFolderName}
                          onChange={(e) =>
                            setNewDropboxFolderName(e.target.value)
                          }
                          placeholder={t.explorer.newFolderPlaceholder}
                          aria-label={t.explorer.newCloudFolderAria}
                          className="select-text min-h-[38px] min-w-0 flex-1 rounded-lg bg-[var(--surface-library)] px-2.5 text-xs text-[var(--text-primary)] outline-none ring-1 ring-[var(--divider)] focus:ring-[var(--accent)]"
                        />
                        <button
                          type="submit"
                          disabled={
                            isCreatingDropboxFolder ||
                            !newDropboxFolderName.trim()
                          }
                          className="min-h-[38px] shrink-0 rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          {isCreatingDropboxFolder
                            ? t.explorer.creatingFolder
                            : t.common.create}
                        </button>
                      </form>
                    )}

                    {/* Folder List */}
                    {isLoadingDropboxSubfolders ? (
                      <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--text-muted)]">
                        <RefreshCw className="h-4 w-4 animate-spin text-[var(--accent)]" />
                        <span>{t.explorer.loadingFolders}</span>
                      </div>
                    ) : dropboxSubfolders.length === 0 ? (
                      <p className="rounded-lg border border-[var(--divider-subtle)] bg-[var(--surface-sheets)] px-3 py-4 text-center text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {isAtDropboxRoot
                          ? t.explorer.emptyRootFoldersHint
                          : t.explorer.emptySubfoldersHint}
                      </p>
                    ) : (
                      <div className="max-h-48 space-y-1 overflow-y-auto pr-0.5">
                        {dropboxSubfolders.map((folder) => {
                          const folderPath =
                            folder.path_display ||
                            folder.path_lower ||
                            `/${folder.name}`;
                          const isScrivNamed = folder.name
                            .toLowerCase()
                            .endsWith('.scriv');
                          const isOpening =
                            openingId === `dbx:${folderPath}`;

                          return (
                            <div
                              key={folder.path_lower || folderPath}
                              className="flex min-h-[46px] items-center justify-between gap-1.5 rounded-lg border border-[var(--divider)] bg-[var(--surface-library)]/70 px-2.5 py-1.5"
                            >
                              <button
                                type="button"
                                disabled={openingId !== null}
                                onClick={() =>
                                  void handleEnterDropboxSubfolder(folder)
                                }
                                className="flex min-h-[38px] min-w-0 flex-1 items-center gap-2 text-left"
                              >
                                <Folder
                                  className={`h-4 w-4 shrink-0 ${
                                    isScrivNamed
                                      ? 'text-[var(--accent)]'
                                      : 'text-[var(--text-muted)]'
                                  }`}
                                />
                                <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                                  {folder.name}
                                </span>
                                <ChevronRight className="ml-auto h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                              </button>

                              <button
                                type="button"
                                data-testid={`select-dropbox-folder-${folder.name}`}
                                disabled={openingId !== null}
                                onClick={() =>
                                  void handleSelectDropboxProject({
                                    pathDisplay: folderPath,
                                    name: folder.name,
                                  })
                                }
                                className="flex min-h-[36px] shrink-0 items-center justify-center rounded-lg bg-[var(--selection-bg)] px-2.5 text-[11px] font-semibold text-[var(--accent)] hover:opacity-90 disabled:opacity-50"
                              >
                                {isOpening ? (
                                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  t.common.select
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {!isAtDropboxRoot && (
                      <button
                        type="button"
                        data-testid="confirm-current-dropbox-folder-btn"
                        disabled={openingId !== null}
                        onClick={() =>
                          void handleSelectDropboxProject({
                            pathDisplay: currentDropboxCrumb.path,
                            name: currentDropboxCrumb.name,
                          })
                        }
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-60"
                      >
                        <Check className="h-4 w-4 shrink-0" />
                        <span className="truncate">
                          {t.explorer.selectCurrentFolderButton(
                            formatDropboxCrumbName(currentDropboxCrumb)
                          )}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {/* Dropbox .scriv Folder List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {t.explorer.dropboxScrivListHeading}
                    </span>
                    <button
                      type="button"
                      disabled={
                        !dropboxStatus.connected || isLoadingDropboxProjects
                      }
                      onClick={() => void refreshDropboxProjectList()}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs text-[var(--accent)] hover:bg-[var(--selection-bg)] disabled:opacity-40"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${
                          isLoadingDropboxProjects ? 'animate-spin' : ''
                        }`}
                      />
                      <span>{t.common.refresh}</span>
                    </button>
                  </div>

                  {!dropboxStatus.connected ? (
                    <p className="rounded-lg border border-[var(--divider-subtle)] bg-[var(--surface-editor)] px-3.5 py-5 text-center text-xs text-[var(--text-muted)]">
                      {t.explorer.connectDropboxToViewScrivHint}
                    </p>
                  ) : availableDropboxProjects.length === 0 &&
                    !isLoadingDropboxProjects ? (
                    <p className="rounded-lg border border-[var(--divider-subtle)] bg-[var(--surface-editor)] px-3.5 py-5 text-center text-xs text-[var(--text-muted)]">
                      {t.explorer.noAutoDropboxScrivFoundHint}
                    </p>
                  ) : (
                    <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                      {availableDropboxProjects.map((proj) => {
                        const isCurrent =
                          storageKind === 'dropbox' &&
                          dropboxMapping?.projectRoot.toLowerCase() ===
                            proj.pathLower;
                        const isOpening =
                          openingId === `dbx:${proj.pathDisplay}`;

                        return (
                          <button
                            key={proj.id || proj.pathLower}
                            type="button"
                            disabled={openingId !== null}
                            onClick={() =>
                              void handleSelectDropboxProject({
                                pathDisplay: proj.pathDisplay,
                                name: proj.name,
                              })
                            }
                            className={`flex min-h-[52px] w-full items-center justify-between rounded-lg border p-3 text-left transition-all ${
                              isCurrent
                                ? 'border-[var(--accent)] bg-[var(--selection-bg)]'
                                : 'border-[var(--divider)] bg-[var(--surface-editor)] hover:bg-[var(--binder-hover)]'
                            }`}
                          >
                            <span className="min-w-0 flex-1 pr-2">
                              <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                                {proj.name}
                              </span>
                              <span className="mt-0.5 block truncate text-[10px] text-[var(--text-muted)]">
                                {proj.pathDisplay}
                              </span>
                            </span>
                            {isOpening ? (
                              <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
                            ) : isCurrent ? (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-medium text-white">
                                <Check className="h-3 w-3" />
                                {t.common.opened}
                              </span>
                            ) : (
                              <span className="shrink-0 text-xs font-semibold text-[var(--accent)]">
                                {t.common.open}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* ==============================================================
                CARD 3: [기기 내부의 .scriv 폴더 열기]
               ============================================================== */}
            <section
              data-testid="launcher-card-local"
              className={`flex flex-col justify-between rounded-lg border p-4 transition-colors ${
                storageKind === 'local'
                  ? 'border-[var(--accent)]/60 bg-[var(--surface-sheets)]'
                  : 'border-[var(--divider)] bg-[var(--surface-sheets)]'
              }`}
            >
              <div className="space-y-4">
                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)] text-[var(--accent)]">
                      <Smartphone className="h-6 w-6" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        {t.explorer.localCardTitle}
                      </h3>
                      <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                        {t.explorer.localCardDesc}
                      </p>
                    </div>
                  </div>
                  {storageKind === 'local' && (
                    <span className="shrink-0 rounded-full bg-[var(--selection-bg)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                      {t.explorer.localActiveBadge}
                    </span>
                  )}
                </div>

                {/* Direct Folder Picker Action */}
                <div className="space-y-2.5 rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)] p-3.5">
                  <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    {t.explorer.localPickerGuidePrefix}
                    <code className="rounded border border-[var(--divider-subtle)] bg-[var(--surface-muted)] px-1 py-0.5 text-[10px]">
                      .scriv
                    </code>
                    {t.explorer.localPickerGuideMiddle}
                    <strong>{t.explorer.localPickerGuideStrong}</strong>
                    {t.explorer.localPickerGuideSuffix}
                  </p>

                  <button
                    type="button"
                    disabled={isPickingLocal}
                    onClick={() => void handlePickLocalFolder()}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--selection-bg)] px-4 text-xs font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]/30 transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    <FolderOpen className="h-4 w-4 shrink-0" />
                    <span>
                      {isPickingLocal
                        ? t.explorer.openingFolderPicker
                        : t.explorer.openLocalScrivButton}
                    </span>
                  </button>
                </div>

                {/* Recent Local Projects List (One-Tap Reopen) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {t.explorer.recentLocalHeading}
                    </span>
                    {recentLocalProjects.length > 0 && (
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {t.explorer.oneTapReopenHint}
                      </span>
                    )}
                  </div>

                  {recentLocalProjects.length === 0 ? (
                    <p className="rounded-lg border border-[var(--divider-subtle)] bg-[var(--surface-editor)] px-3.5 py-5 text-center text-xs text-[var(--text-muted)]">
                      {t.explorer.emptyRecentLocalHint}
                    </p>
                  ) : (
                    <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                      {recentLocalProjects.map((recent) => {
                        const isCurrent =
                          storageKind === 'local' &&
                          localProjectRoot === recent.path;
                        const isOpening = openingId === recent.path;

                        return (
                          <div
                            key={recent.path}
                            className={`flex min-h-[54px] items-center justify-between gap-1 rounded-lg border p-2.5 transition-all ${
                              isCurrent
                                ? 'border-[var(--accent)] bg-[var(--selection-bg)]'
                                : 'border-[var(--divider)] bg-[var(--surface-editor)] hover:bg-[var(--binder-hover)]'
                            }`}
                          >
                            <button
                              type="button"
                              disabled={openingId !== null}
                              onClick={() =>
                                void handleReopenRecentLocal(recent.path)
                              }
                              className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-1.5 truncate text-xs font-semibold text-[var(--text-primary)]">
                                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                                  <span className="truncate">{recent.name}</span>
                                </span>
                                <span className="mt-0.5 block truncate text-[10px] text-[var(--text-muted)]">
                                  {formatReadableLocalPath(
                                    recent.path,
                                    t.explorer.internalStoragePrefix
                                  )}
                                </span>
                              </span>

                              {isOpening ? (
                                <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
                              ) : isCurrent ? (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-medium text-white">
                                  <Check className="h-3 w-3" />
                                  {t.common.opened}
                                </span>
                              ) : (
                                <span className="shrink-0 px-1.5 text-xs font-semibold text-[var(--accent)]">
                                  {t.common.open}
                                </span>
                              )}
                            </button>

                            <button
                              type="button"
                              aria-label={t.explorer.removeFromRecentAria(
                                recent.name
                              )}
                              onClick={() =>
                                removeRecentLocalProjectItem(recent.path)
                              }
                              className="flex min-h-[44px] min-w-[38px] shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* Active Storage Provider & Auto-Backup Status Banner */}
          {(driveMapping ||
            dropboxMapping ||
            (storageKind === 'local' && localProjectRoot)) && (
            <div className="rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] p-3.5 text-[11px] text-[var(--text-secondary)]">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>
                  {storageKind === 'local'
                    ? t.explorer.activeLocalAdapterLabel
                    : storageKind === 'dropbox'
                      ? t.explorer.activeDropboxAdapterLabel
                      : t.explorer.activeDriveAdapterLabel}
                </span>
              </div>
              <div className="space-y-0.5 text-[10px] text-[var(--text-muted)]">
                {storageKind === 'local' && localProjectRoot ? (
                  <p className="truncate">
                    {t.explorer.localPathLabel(
                      formatReadableLocalPath(
                        localProjectRoot,
                        t.explorer.internalStoragePrefix
                      )
                    )}
                  </p>
                ) : storageKind === 'dropbox' && dropboxMapping ? (
                  <>
                    <p className="truncate">
                      .scrivx Path: {dropboxMapping.scrivxPath}
                    </p>
                    <p className="truncate">
                      Files/Data Path: {dropboxMapping.dataFolderPath} (
                      {t.explorer.mappedUuidCountLabel(mappedDropboxUuidCount)})
                    </p>
                  </>
                ) : driveMapping ? (
                  <>
                    <p className="truncate">
                      .scrivx ID: {driveMapping.scrivxFileId} (
                      {driveMapping.scrivxFileName})
                    </p>
                    <p className="truncate">
                      Files/Data ID: {driveMapping.dataFolderId} (
                      {t.explorer.mappedUuidCountLabel(mappedUuidCount)})
                    </p>
                  </>
                ) : null}
                {lastBackupScrivxName && (
                  <p className="truncate text-[var(--accent)]">
                    {t.explorer.latestAutoBackupLabel(lastBackupScrivxName)}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
