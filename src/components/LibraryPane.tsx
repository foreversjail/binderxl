import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  Folder,
  FolderOpen,
  FolderPlus,
  Settings,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { EMPTY_PROJECT_NAME } from '../data/mockScrivenerProject';
import {
  ActiveDragState,
  usePressDragReorder,
} from '../hooks/usePressDragReorder';
import { useI18n } from '../lib/i18n';
import { DisallowedNonLocalUriError } from '../lib/storage';
import { useScrivStore } from '../store/useScrivStore';
import { BinderItem } from '../types/scrivener';
import {
  findItemByUuid,
  isFolderType,
  isSystemRootFolder,
} from '../utils/treeUtils';
import { TextPromptDialog } from './ItemActionDialog';

/**
 * Clean vector Google Drive emblem for clear Cloud vs Local visual distinction (Step 7 Section 5)
 */
export const GoogleDriveLogoIcon: React.FC<{ className?: string }> = ({
  className = 'h-4 w-4',
}) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    className={className}
    fill="none"
  >
    <path d="M8.5 3.5h7l5.5 9.5h-7L8.5 3.5Z" fill="#FBBC04" />
    <path d="M3 13l5.5-9.5 3.5 6L6.5 19 3 13Z" fill="#0F9D58" />
    <path d="M6.5 19h11L21 13H10l-3.5 6Z" fill="#4285F4" />
  </svg>
);

/**
 * Clean vector Dropbox emblem for clear multi-cloud visual distinction (Step 8 Section 4)
 */
export const DropboxLogoIcon: React.FC<{ className?: string }> = ({
  className = 'h-4 w-4',
}) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    className={className}
    fill="none"
  >
    <path d="M7 3.5 12 6.8 7 10.1 2 6.8 7 3.5Z" fill="#0061FF" />
    <path d="M17 3.5 22 6.8 17 10.1 12 6.8 17 3.5Z" fill="#0061FF" />
    <path d="M2 13.4 7 10.1 12 13.4 7 16.7 2 13.4Z" fill="#0061FF" />
    <path d="M22 13.4 17 16.7 12 13.4 17 10.1 22 13.4Z" fill="#0061FF" />
    <path d="M7 17.8 12 14.5 17 17.8 12 21.1 7 17.8Z" fill="#0061FF" />
  </svg>
);

interface FolderTreeNodeProps {
  item: BinderItem;
  parentKey: string;
  depth: number;
  hasOpenProject: boolean;
  selectedFolderId: string;
  expandedIds: string[];
  editingFolderId: string | null;
  editingTitle: string;
  armedUuid: string | null;
  dragState: ActiveDragState | null;
  getItemDragProps: ReturnType<typeof usePressDragReorder>['getItemDragProps'];
  consumeInteractionClick: () => boolean;
  onSelect: (uuid: string) => void;
  onToggleExpand: (uuid: string) => void;
  onChangeEditingTitle: (next: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
}

const FolderTreeNode: React.FC<FolderTreeNodeProps> = ({
  item,
  parentKey,
  depth,
  hasOpenProject,
  selectedFolderId,
  expandedIds,
  editingFolderId,
  editingTitle,
  armedUuid,
  dragState,
  getItemDragProps,
  consumeInteractionClick,
  onSelect,
  onToggleExpand,
  onChangeEditingTitle,
  onCommitRename,
  onCancelRename,
}) => {
  const { t } = useI18n();
  const documents = useScrivStore((s) => s.documents);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const childFolders = item.children.filter((c) => isFolderType(c.type));
  const hasChildFolders = childFolders.length > 0;
  const isExpanded = expandedIds.includes(item.uuid);
  const isSelected = selectedFolderId === item.uuid;
  const isEditing = editingFolderId === item.uuid;
  const isTrash = item.type === 'TrashFolder';

  const isArmed = armedUuid === item.uuid;
  const isDragging = dragState?.draggedUuid === item.uuid;
  const isDropBefore =
    dragState?.parentKey === parentKey &&
    dragState?.overUuid === item.uuid &&
    dragState.position === 'before';
  const isDropAfter =
    dragState?.parentKey === parentKey &&
    dragState?.overUuid === item.uuid &&
    dragState.position === 'after';

  useEffect(() => {
    if (isEditing) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [isEditing]);

  const displayTitle =
    !hasOpenProject && isSystemRootFolder(item.type)
      ? t.library.emptySystemFolderTitle(item.type, item.title)
      : item.title;

  const dragProps = getItemDragProps({
    uuid: item.uuid,
    parentKey,
    label: displayTitle,
    disabled: isTrash || isEditing,
  });

  const renderFolderIcon = () => {
    const iconClass = `h-[17px] w-[17px] shrink-0 ${
      isSelected
        ? 'text-[var(--accent)]'
        : item.type === 'TrashFolder'
          ? 'text-[var(--text-muted)]'
          : 'text-[var(--text-secondary)]'
    }`;

    if (item.type === 'DraftFolder') return <BookOpen className={iconClass} />;
    if (item.type === 'ResearchFolder')
      return <Archive className={iconClass} />;
    if (item.type === 'TrashFolder') return <Trash2 className={iconClass} />;
    return isExpanded && hasChildFolders ? (
      <FolderOpen className={iconClass} />
    ) : (
      <Folder className={iconClass} />
    );
  };

  // Count direct & nested sheets softly
  const countSheets = (node: BinderItem): number =>
    node.children.reduce(
      (acc, c) => acc + (c.type === 'Text' ? 1 : countSheets(c)),
      0
    );
  const sheetCount = countSheets(item);
  void documents;

  return (
    <div>
      <div
        {...dragProps}
        onClick={() => {
          if (isEditing || consumeInteractionClick()) return;
          onSelect(item.uuid);
        }}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        className={`group relative flex min-h-[44px] cursor-pointer select-none items-center rounded-xl pr-3 transition-all ${
          isDragging
            ? 'bg-[var(--selection-bg)] opacity-55 ring-2 ring-[var(--accent)]/60'
            : isArmed
              ? 'scale-[0.99] bg-[var(--selection-bg)]/80 ring-1 ring-[var(--accent)]/50'
              : isSelected
                ? 'bg-[var(--selection-bg)] font-medium text-[var(--text-primary)]'
                : 'text-[var(--text-primary)]/90 hover:bg-black/[0.035] dark:hover:bg-white/[0.04]'
        }`}
      >
        {isDropBefore && (
          <span
            aria-hidden="true"
            data-testid="folder-drop-indicator-before"
            className="pointer-events-none absolute inset-x-2 -top-[1px] z-20 h-[2px] rounded-full bg-[var(--accent)]"
          />
        )}
        {isDropAfter && (
          <span
            aria-hidden="true"
            data-testid="folder-drop-indicator-after"
            className="pointer-events-none absolute inset-x-2 -bottom-[1px] z-20 h-[2px] rounded-full bg-[var(--accent)]"
          />
        )}

        {hasChildFolders ? (
          <button
            type="button"
            aria-label={
              isExpanded
                ? t.library.collapseSubfolders
                : t.library.expandSubfolders
            }
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(item.uuid);
            }}
            className="flex min-h-[44px] min-w-[36px] shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
          >
            <ChevronRight
              className={`h-3.5 w-3.5 transition-transform duration-200 ${
                isExpanded ? 'rotate-90' : ''
              }`}
            />
          </button>
        ) : (
          <span className="w-[26px] shrink-0" />
        )}

        <div className="flex min-w-0 flex-1 items-center gap-2.5 py-2">
          {renderFolderIcon()}
          {isEditing ? (
            <input
              ref={renameInputRef}
              type="text"
              data-inline-rename-input="true"
              data-testid={`folder-rename-input-${item.uuid}`}
              value={editingTitle}
              aria-label={t.library.renameFolderTitle}
              onChange={(e) => onChangeEditingTitle(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onCommitRename();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onCancelRename();
                }
              }}
              onBlur={() => {
                onCommitRename();
              }}
              className="w-full min-w-0 select-text rounded-md bg-[var(--surface-editor)] px-2 py-1 text-[14px] font-normal leading-snug text-[var(--text-primary)] outline-none ring-2 ring-[var(--accent)]"
            />
          ) : (
            <span className="truncate text-[14px] leading-snug">
              {displayTitle}
            </span>
          )}
        </div>

        {!isEditing && sheetCount > 0 && (
          <span className="shrink-0 pl-1.5 text-xs tabular-nums text-[var(--text-muted)]">
            {sheetCount}
          </span>
        )}
      </div>

      {hasChildFolders && isExpanded && (
        <div className="mt-0.5 space-y-0.5">
          {childFolders.map((sub) => (
            <FolderTreeNode
              key={sub.uuid}
              item={sub}
              parentKey={item.uuid}
              depth={depth + 1}
              hasOpenProject={hasOpenProject}
              selectedFolderId={selectedFolderId}
              expandedIds={expandedIds}
              editingFolderId={editingFolderId}
              editingTitle={editingTitle}
              armedUuid={armedUuid}
              dragState={dragState}
              getItemDragProps={getItemDragProps}
              consumeInteractionClick={consumeInteractionClick}
              onSelect={onSelect}
              onToggleExpand={onToggleExpand}
              onChangeEditingTitle={onChangeEditingTitle}
              onCommitRename={onCommitRename}
              onCancelRename={onCancelRename}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const LibraryPane: React.FC = () => {
  const { t } = useI18n();
  const projectName = useScrivStore((s) => s.projectName);
  const storageKind = useScrivStore((s) => s.storageKind);
  const localProjectRoot = useScrivStore((s) => s.localProjectRoot);
  const driveMapping = useScrivStore((s) => s.driveMapping);
  const dropboxMapping = useScrivStore((s) => s.dropboxMapping);
  const recentLocalProjects = useScrivStore((s) => s.recentLocalProjects);
  const driveStatus = useScrivStore((s) => s.driveStatus);
  const dropboxStatus = useScrivStore((s) => s.dropboxStatus);
  const binder = useScrivStore((s) => s.binder);
  const selectedFolderId = useScrivStore((s) => s.selectedFolderId);
  const expandedFolderIds = useScrivStore((s) => s.expandedFolderIds);

  const selectFolder = useScrivStore((s) => s.selectFolder);
  const toggleFolderExpand = useScrivStore((s) => s.toggleFolderExpand);
  const addRootFolder = useScrivStore((s) => s.addRootFolder);
  const renameBinderItem = useScrivStore((s) => s.renameBinderItem);
  const reorderBinderItem = useScrivStore((s) => s.reorderBinderItem);
  const setSettingsOpen = useScrivStore((s) => s.setSettingsOpen);
  const setProjectExplorerOpen = useScrivStore((s) => s.setProjectExplorerOpen);
  const startOneClickGoogleLogin = useScrivStore(
    (s) => s.startOneClickGoogleLogin
  );
  const startOneClickDropboxLogin = useScrivStore(
    (s) => s.startOneClickDropboxLogin
  );
  const pickAndOpenLocalFolder = useScrivStore((s) => s.pickAndOpenLocalFolder);
  const openLocalFolderByPath = useScrivStore((s) => s.openLocalFolderByPath);

  const [isNewRootOpen, setIsNewRootOpen] = useState(false);
  const [isStorageDrawerExpanded, setIsStorageDrawerExpanded] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const editingFolderIdRef = useRef<string | null>(null);
  const editingTitleRef = useRef('');

  const rootFolders = binder.filter((item) => isFolderType(item.type));
  const hasOpenProject = Boolean(
    driveMapping ||
      dropboxMapping ||
      (storageKind === 'local' && localProjectRoot)
  );
  const displayedProjectTitle =
    projectName === EMPTY_PROJECT_NAME
      ? t.library.noProjectOpen
      : projectName.replace(/\.scriv$/i, '');

  const startInlineRename = useCallback(
    (uuid: string) => {
      const target = findItemByUuid(binder, uuid);
      if (!target || target.type === 'TrashFolder') return;
      const initialTitle =
        !hasOpenProject && isSystemRootFolder(target.type)
          ? t.library.emptySystemFolderTitle(target.type, target.title)
          : target.title;
      editingFolderIdRef.current = target.uuid;
      editingTitleRef.current = initialTitle;
      setEditingFolderId(target.uuid);
      setEditingTitle(initialTitle);
    },
    [binder, hasOpenProject, t.library]
  );

  const cancelInlineRename = useCallback(() => {
    editingFolderIdRef.current = null;
    setEditingFolderId(null);
  }, []);

  const commitInlineRename = useCallback(() => {
    const activeId = editingFolderIdRef.current;
    if (!activeId) return;
    editingFolderIdRef.current = null;
    setEditingFolderId(null);
    const trimmed = editingTitleRef.current.trim();
    if (trimmed) {
      renameBinderItem(activeId, trimmed);
    }
  }, [renameBinderItem]);

  const handleChangeEditingTitle = useCallback((next: string) => {
    editingTitleRef.current = next;
    setEditingTitle(next);
  }, []);

  const {
    containerRef,
    armedUuid,
    dragState,
    getItemDragProps,
    consumeInteractionClick,
  } = usePressDragReorder({
    onReorder: reorderBinderItem,
    onLongPressHold: startInlineRename,
    onCancelLongPressHold: cancelInlineRename,
  });

  const isOnlineConnected = driveStatus.connected && driveStatus.isOnline;
  const isDropboxOnlineConnected =
    dropboxStatus.connected && dropboxStatus.isOnline;

  const formatLocalOpenError = (err: unknown, fallback: string): string => {
    if (err instanceof DisallowedNonLocalUriError) {
      return err.reason === 'google-drive'
        ? t.explorer.blockedGoogleDriveInLocalError
        : t.explorer.blockedExternalCloudInLocalError;
    }
    return err instanceof Error ? err.message : fallback;
  };

  const handleOpenLocalFolder = async () => {
    setLocalError(null);
    try {
      await pickAndOpenLocalFolder();
    } catch (err) {
      setLocalError(formatLocalOpenError(err, t.library.openLocalFailed));
    }
  };

  const handleOpenRecentLocal = async (path: string) => {
    setLocalError(null);
    try {
      await openLocalFolderByPath(path);
    } catch (err) {
      setLocalError(formatLocalOpenError(err, t.library.reopenRecentFailed));
    }
  };

  return (
    <aside className="flex h-full w-full flex-col bg-[var(--surface-library)] text-[var(--text-primary)]">
      {/* Top Active Project Header with Cloud vs Local Icon Badge (Step 7 Section 5) */}
      <div className="shrink-0 px-3 pb-1.5 pt-3.5 md:pt-4">
        <button
          type="button"
          onClick={() => setProjectExplorerOpen(true)}
          title={t.library.switchProjectTitle}
          className="flex min-h-[58px] w-full flex-col justify-center rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
        >
          <div
            data-testid="storage-mode-badge"
            data-storage-kind={storageKind}
            className="mb-1.5 flex w-full items-center gap-2 text-xs text-[var(--text-secondary)]"
          >
            {storageKind === 'local' ? (
              <>
                <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                <Smartphone className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span className="truncate font-medium">
                  {t.library.localMode}
                </span>
              </>
            ) : storageKind === 'dropbox' ? (
              isDropboxOnlineConnected ? (
                <>
                  <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                  <DropboxLogoIcon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate font-medium">
                    {dropboxStatus.email ?? t.library.dropboxConnected}
                  </span>
                </>
              ) : !dropboxStatus.connected && !dropboxMapping ? (
                <>
                  <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-zinc-400" />
                  <DropboxLogoIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span className="truncate">
                    {t.library.dropboxDisconnectedOpen}
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                  <CloudOff className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <span className="truncate">
                    {t.library.workingOffline(dropboxStatus.dirtyCount)}
                  </span>
                </>
              )
            ) : isOnlineConnected ? (
              <>
                <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                <GoogleDriveLogoIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate font-medium">
                  {driveStatus.email ?? t.library.driveConnected}
                </span>
              </>
            ) : !driveStatus.connected && !driveMapping ? (
              <>
                <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-zinc-400" />
                <GoogleDriveLogoIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span className="truncate">
                  {t.library.driveDisconnectedOpen}
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                <CloudOff className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <span className="truncate">
                  {t.library.workingOffline(driveStatus.dirtyCount)}
                </span>
              </>
            )}
          </div>

          <div className="flex w-full items-center justify-between gap-2">
            <h1 className="truncate text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
              {displayedProjectTitle}
            </h1>
            <span
              data-testid="project-storage-pill"
              data-storage-kind={storageKind}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-[var(--text-muted)] dark:bg-white/[0.07]"
            >
              {storageKind === 'local' ? (
                <>
                  <FolderOpen className="h-3 w-3 text-[var(--accent)]" />
                  <span>{t.library.localScrivBadge}</span>
                </>
              ) : storageKind === 'dropbox' ? (
                <>
                  <DropboxLogoIcon className="h-3 w-3" />
                  <span>{t.library.dropboxBadge}</span>
                </>
              ) : (
                <>
                  <GoogleDriveLogoIcon className="h-3 w-3" />
                  <span>{t.library.googleDriveBadge}</span>
                </>
              )}
            </span>
          </div>
        </button>
      </div>

      {/* Scrollable Navigation Area: Cloud/Local Project Sections + Binder Root Folder Tree */}
      <nav
        ref={(el) => {
          containerRef.current = el;
        }}
        aria-label={t.library.binderTreeAria}
        className="flex-1 space-y-2 overflow-y-auto px-3 py-1.5"
      >
        {/* Step 7 Section 4.2: [클라우드(Google Drive) 프로젝트] & [내 기기(로컬) 프로젝트] */}
        <div className="rounded-xl border border-[var(--divider)] bg-black/[0.02] p-2 dark:bg-white/[0.025]">
          <button
            type="button"
            data-testid="storage-drawer-toggle"
            aria-expanded={isStorageDrawerExpanded}
            onClick={() => setIsStorageDrawerExpanded((v) => !v)}
            className="flex min-h-[36px] w-full items-center justify-between px-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <span>{t.library.projectStorage}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${
                isStorageDrawerExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          {isStorageDrawerExpanded && (
            <div className="mt-1.5 space-y-2.5">
              {/* 1) 클라우드 프로젝트 (Google Drive & Dropbox 1열 배치) */}
              <div
                data-testid="sidebar-cloud-projects-section"
                className="space-y-1.5"
              >
                <p className="px-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                  {t.library.cloudProjectSection}
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {driveStatus.connected ? (
                    <button
                      type="button"
                      data-testid="sidebar-google-cloud-btn"
                      onClick={() => setProjectExplorerOpen(true)}
                      className="flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 rounded-xl bg-[var(--surface-editor)] px-3 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] ring-1 ring-[var(--divider)] transition-colors hover:bg-black/[0.03]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <GoogleDriveLogoIcon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {driveStatus.email ?? t.library.driveScrivListFallback}
                        </span>
                      </span>
                      <Cloud className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="sidebar-google-cloud-btn"
                      onClick={() => {
                        void startOneClickGoogleLogin().catch((err) => {
                          setLocalError(
                            err instanceof Error
                              ? err.message
                              : t.library.googleLoginFailed
                          );
                        });
                      }}
                      className="flex min-h-[44px] w-full min-w-0 items-center justify-center gap-2 rounded-xl bg-[var(--surface-editor)] px-3 py-1.5 text-center text-xs font-semibold leading-tight text-[var(--text-primary)] ring-1 ring-[var(--divider)] transition-colors hover:bg-black/[0.03]"
                    >
                      <GoogleDriveLogoIcon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {t.library.continueWithGoogle}
                      </span>
                    </button>
                  )}

                  {dropboxStatus.connected ? (
                    <button
                      type="button"
                      data-testid="sidebar-dropbox-cloud-btn"
                      onClick={() => setProjectExplorerOpen(true)}
                      className="flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 rounded-xl bg-[var(--surface-editor)] px-3 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] ring-1 ring-[var(--divider)] transition-colors hover:bg-black/[0.03]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <DropboxLogoIcon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {dropboxStatus.email ??
                            t.library.dropboxScrivListFallback}
                        </span>
                      </span>
                      <Cloud className="h-3.5 w-3.5 shrink-0 text-[#0061FF]" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="sidebar-dropbox-cloud-btn"
                      onClick={() => {
                        void startOneClickDropboxLogin().catch((err) => {
                          setLocalError(
                            err instanceof Error
                              ? err.message
                              : t.library.dropboxLoginFailed
                          );
                        });
                      }}
                      className="flex min-h-[44px] w-full min-w-0 items-center justify-center gap-2 rounded-xl bg-[var(--surface-editor)] px-3 py-1.5 text-center text-xs font-semibold leading-tight text-[var(--text-primary)] ring-1 ring-[var(--divider)] transition-colors hover:bg-black/[0.03]"
                    >
                      <DropboxLogoIcon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {t.library.continueWithDropbox}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* 2) 내 기기(로컬) 프로젝트 */}
              <div className="space-y-1.5 border-t border-[var(--divider)] pt-2">
                <p className="px-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                  {t.library.localProjectSection}
                </p>
                <button
                  type="button"
                  onClick={() => void handleOpenLocalFolder()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--selection-bg)] px-3 text-xs font-semibold text-[var(--accent)] transition-opacity hover:opacity-90"
                >
                  <Smartphone className="h-3.5 w-3.5 shrink-0" />
                  <span>{t.library.openLocalScrivButton}</span>
                </button>

                {recentLocalProjects.length > 0 && (
                  <div className="space-y-1 pt-0.5">
                    <p className="px-1.5 text-[10px] font-medium text-[var(--text-muted)]">
                      {t.library.recentLocalProjects}
                    </p>
                    {recentLocalProjects.slice(0, 3).map((recent) => {
                      const isCurrentLocal =
                        storageKind === 'local' &&
                        localProjectRoot === recent.path;
                      return (
                        <button
                          key={recent.path}
                          type="button"
                          onClick={() => void handleOpenRecentLocal(recent.path)}
                          className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                            isCurrentLocal
                              ? 'bg-[var(--selection-bg)] font-semibold text-[var(--accent)]'
                              : 'text-[var(--text-primary)]/90 hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                            <span className="truncate">
                              {recent.name.replace(/\.scriv$/i, '')}
                            </span>
                          </span>
                          {isCurrentLocal && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {localError && (
                <p className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                  {localError}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Binder Root Folders */}
        <div className="space-y-0.5 pt-1">
          <p className="px-3 pb-1 pt-0.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            {t.library.binderLibrary}
          </p>
          {rootFolders.map((folder) => (
            <FolderTreeNode
              key={folder.uuid}
              item={folder}
              parentKey="__root__"
              depth={0}
              hasOpenProject={hasOpenProject}
              selectedFolderId={selectedFolderId}
              expandedIds={expandedFolderIds}
              editingFolderId={editingFolderId}
              editingTitle={editingTitle}
              armedUuid={armedUuid}
              dragState={dragState}
              getItemDragProps={getItemDragProps}
              consumeInteractionClick={consumeInteractionClick}
              onSelect={(uuid) => selectFolder(uuid, true)}
              onToggleExpand={toggleFolderExpand}
              onChangeEditingTitle={handleChangeEditingTitle}
              onCommitRename={commitInlineRename}
              onCancelRename={cancelInlineRename}
            />
          ))}
        </div>
      </nav>

      {dragState && (
        <div
          aria-hidden="true"
          style={{
            left: `${dragState.clientX + 12}px`,
            top: `${dragState.clientY - 18}px`,
          }}
          className="pointer-events-none fixed z-50 flex max-w-[200px] items-center gap-2 rounded-xl bg-[var(--surface-editor)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-lg ring-1 ring-[var(--accent)]/50"
        >
          <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          <span className="truncate">{dragState.label}</span>
        </div>
      )}

      {/* Bottom Bar: Add Root Folder + Settings */}
      <div className="flex shrink-0 items-center justify-between border-t border-[var(--divider)] px-3 py-2.5 md:py-2">
        <button
          type="button"
          onClick={() => setIsNewRootOpen(true)}
          className="flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]"
        >
          <FolderPlus className="h-4 w-4 text-[var(--accent)]" />
          <span>{t.library.newRootFolder}</span>
        </button>

        <button
          type="button"
          aria-label={t.library.openSettingsAria}
          onClick={() => setSettingsOpen(true)}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]"
        >
          <Settings className="h-[18px] w-[18px]" />
        </button>
      </div>

      {/* New Root Folder Modal */}
      <TextPromptDialog
        open={isNewRootOpen}
        title={t.library.addNewRootFolderTitle}
        placeholder={t.library.folderNamePlaceholder}
        initialValue={t.common.newFolder}
        confirmLabel={t.common.add}
        onClose={() => setIsNewRootOpen(false)}
        onConfirm={(title) => {
          addRootFolder(title);
        }}
      />
    </aside>
  );
};
