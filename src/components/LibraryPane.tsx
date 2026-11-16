import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  Feather,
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
  normalizeBinderTitle,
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
  const { locale, t } = useI18n();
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
      : normalizeBinderTitle(item.title, item.type, locale);

  const dragProps = getItemDragProps({
    uuid: item.uuid,
    parentKey,
    label: displayTitle,
    disabled: isTrash || isEditing,
  });

  const renderFolderIcon = () => {
    const iconClass = `h-4 w-4 shrink-0 transition-colors ${
      isSelected
        ? 'text-[var(--accent)]'
        : isTrash
          ? 'text-[var(--text-muted)] opacity-75'
          : 'text-[var(--text-secondary)] opacity-80'
    }`;

    if (item.type === 'DraftFolder') {
      return <BookOpen className={iconClass} strokeWidth={1.6} />;
    }
    if (item.type === 'ResearchFolder') {
      return <Archive className={iconClass} strokeWidth={1.6} />;
    }
    if (isTrash) {
      return <Trash2 className={iconClass} strokeWidth={1.6} />;
    }
    return isExpanded && hasChildFolders ? (
      <FolderOpen className={iconClass} strokeWidth={1.6} />
    ) : (
      <Folder className={iconClass} strokeWidth={1.6} />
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
        style={{ paddingLeft: `${depth * 15 + 4}px` }}
        className={`group relative flex min-h-[40px] cursor-pointer select-none items-center rounded-md pr-2.5 text-[13.5px] transition-colors md:min-h-[34px] ${
          isDragging
            ? 'bg-[var(--selection-bg)] opacity-55 ring-1 ring-[var(--accent)]/60'
            : isArmed
              ? 'scale-[0.99] bg-[var(--selection-bg)]/80 ring-1 ring-[var(--accent)]/50'
              : isSelected
                ? 'bg-[var(--binder-active)] font-medium text-[var(--text-primary)]'
                : isTrash
                  ? 'text-[var(--text-secondary)] opacity-80 hover:bg-[var(--binder-hover)] hover:opacity-100'
                  : 'text-[var(--text-primary)]/90 hover:bg-[var(--binder-hover)]'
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
            className="flex min-h-[36px] min-w-[26px] shrink-0 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] md:min-h-[28px]"
          >
            <ChevronRight
              strokeWidth={1.6}
              className={`h-3.5 w-3.5 transition-transform duration-150 ${
                isExpanded ? 'rotate-90' : ''
              }`}
            />
          </button>
        ) : (
          <span className="w-[22px] shrink-0" />
        )}

        <div className="flex min-w-0 flex-1 items-center gap-2 py-1.5">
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
              className="w-full min-w-0 select-text rounded bg-[var(--surface-editor)] px-2 py-0.5 text-[13.5px] font-normal leading-snug text-[var(--text-primary)] outline-none ring-1.5 ring-[var(--accent)]"
            />
          ) : (
            <span className="truncate leading-snug">{displayTitle}</span>
          )}
        </div>

        {!isEditing && sheetCount > 0 && (
          <span className="shrink-0 pl-1.5 text-[11px] tabular-nums text-[var(--text-muted)] opacity-80">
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
  const { locale, t } = useI18n();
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
  const primaryRootFolders = rootFolders.filter(
    (item) => item.type !== 'TrashFolder'
  );
  const trashRootFolders = rootFolders.filter(
    (item) => item.type === 'TrashFolder'
  );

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
          : normalizeBinderTitle(target.title, target.type, locale);
      editingFolderIdRef.current = target.uuid;
      editingTitleRef.current = initialTitle;
      setEditingFolderId(target.uuid);
      setEditingTitle(initialTitle);
    },
    [binder, hasOpenProject, locale, t.library]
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
    <aside className="shadow-binder flex h-full w-full flex-col bg-[var(--surface-library)] text-[var(--text-primary)]">
      {/* Top Active Project Header */}
      <div className="shrink-0 px-2.5 pb-2 pt-3.5 md:pt-4">
        <button
          type="button"
          onClick={() => setProjectExplorerOpen(true)}
          title={t.library.switchProjectTitle}
          className="flex min-h-[52px] w-full flex-col justify-center rounded-md px-2.5 py-2 text-left transition-colors hover:bg-[var(--binder-hover)]"
        >
          <div className="flex w-full min-w-0 items-center gap-2">
            <Feather
              className="h-4 w-4 shrink-0 text-[var(--accent)]"
              strokeWidth={1.6}
            />
            <h1 className="truncate text-[15.5px] font-semibold tracking-tight text-[var(--text-primary)]">
              {displayedProjectTitle}
            </h1>
          </div>

          <div
            data-testid="storage-mode-badge"
            data-storage-kind={storageKind}
            className="mt-1.5 flex w-full items-center gap-1.5 text-[11px] text-[var(--text-muted)]"
          >
            {storageKind === 'local' ? (
              <>
                <span className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                <Smartphone
                  className="h-3 w-3 shrink-0 text-[var(--accent)]"
                  strokeWidth={1.6}
                />
                <span className="truncate">{t.library.localMode}</span>
              </>
            ) : storageKind === 'dropbox' ? (
              isDropboxOnlineConnected ? (
                <>
                  <span className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                  <DropboxLogoIcon className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {dropboxStatus.email ?? t.library.dropboxConnected}
                  </span>
                </>
              ) : !dropboxStatus.connected && !dropboxMapping ? (
                <>
                  <span className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]/50" />
                  <DropboxLogoIcon className="h-3 w-3 shrink-0 opacity-70" />
                  <span className="truncate">
                    {t.library.dropboxDisconnectedOpen}
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  <CloudOff
                    className="h-3 w-3 shrink-0 text-[var(--text-muted)]"
                    strokeWidth={1.6}
                  />
                  <span className="truncate">
                    {t.library.workingOffline(dropboxStatus.dirtyCount)}
                  </span>
                </>
              )
            ) : isOnlineConnected ? (
              <>
                <span className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                <GoogleDriveLogoIcon className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {driveStatus.email ?? t.library.driveConnected}
                </span>
              </>
            ) : !driveStatus.connected && !driveMapping ? (
              <>
                <span className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]/50" />
                <GoogleDriveLogoIcon className="h-3 w-3 shrink-0 opacity-70" />
                <span className="truncate">
                  {t.library.driveDisconnectedOpen}
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                <CloudOff
                  className="h-3 w-3 shrink-0 text-[var(--text-muted)]"
                  strokeWidth={1.6}
                />
                <span className="truncate">
                  {t.library.workingOffline(driveStatus.dirtyCount)}
                </span>
              </>
            )}
          </div>
        </button>
      </div>

      {/* Scrollable Navigation Area: Cloud/Local Project Sections + Binder Root Folder Tree */}
      <nav
        ref={(el) => {
          containerRef.current = el;
        }}
        aria-label={t.library.binderTreeAria}
        className="flex-1 space-y-4 overflow-y-auto px-2.5 pb-4 pt-1"
      >
        {/* Project Storage Drawer */}
        <div className="rounded-md border border-[var(--divider)] bg-[var(--surface-editor)]/55 p-1.5">
          <button
            type="button"
            data-testid="storage-drawer-toggle"
            aria-expanded={isStorageDrawerExpanded}
            onClick={() => setIsStorageDrawerExpanded((v) => !v)}
            className="flex min-h-[30px] w-full items-center justify-between rounded px-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
          >
            <span>{t.library.projectStorage}</span>
            <ChevronDown
              strokeWidth={1.6}
              className={`h-3.5 w-3.5 transition-transform ${
                isStorageDrawerExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          {isStorageDrawerExpanded && (
            <div className="mt-1.5 space-y-2.5 px-0.5 pb-1">
              {/* 1) 클라우드 프로젝트 (Google Drive & Dropbox 1열 배치) */}
              <div
                data-testid="sidebar-cloud-projects-section"
                className="space-y-1.5"
              >
                <p className="px-1 text-[10.5px] font-semibold text-[var(--text-secondary)]">
                  {t.library.cloudProjectSection}
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {driveStatus.connected ? (
                    <button
                      type="button"
                      data-testid="sidebar-google-cloud-btn"
                      onClick={() => setProjectExplorerOpen(true)}
                      className="flex min-h-[38px] w-full min-w-0 items-center justify-between gap-2 rounded-md border border-[var(--divider)] bg-[var(--surface-editor)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <GoogleDriveLogoIcon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {driveStatus.email ?? t.library.driveScrivListFallback}
                        </span>
                      </span>
                      <Cloud
                        className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                        strokeWidth={1.6}
                      />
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
                      className="flex min-h-[38px] w-full min-w-0 items-center justify-center gap-2 rounded-md border border-[var(--divider)] bg-[var(--surface-editor)] px-2.5 py-1.5 text-center text-xs font-medium leading-tight text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)]"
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
                      className="flex min-h-[38px] w-full min-w-0 items-center justify-between gap-2 rounded-md border border-[var(--divider)] bg-[var(--surface-editor)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <DropboxLogoIcon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {dropboxStatus.email ??
                            t.library.dropboxScrivListFallback}
                        </span>
                      </span>
                      <Cloud
                        className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                        strokeWidth={1.6}
                      />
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
                      className="flex min-h-[38px] w-full min-w-0 items-center justify-center gap-2 rounded-md border border-[var(--divider)] bg-[var(--surface-editor)] px-2.5 py-1.5 text-center text-xs font-medium leading-tight text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)]"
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
                <p className="px-1 text-[10.5px] font-semibold text-[var(--text-secondary)]">
                  {t.library.localProjectSection}
                </p>
                <button
                  type="button"
                  onClick={() => void handleOpenLocalFolder()}
                  className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-md bg-[var(--selection-bg)] px-2.5 text-xs font-semibold text-[var(--accent)] transition-opacity hover:opacity-90"
                >
                  <Smartphone className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
                  <span>{t.library.openLocalScrivButton}</span>
                </button>

                {recentLocalProjects.length > 0 && (
                  <div className="space-y-0.5 pt-0.5">
                    <p className="px-1 text-[10px] font-medium text-[var(--text-muted)]">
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
                          className={`flex min-h-[36px] w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors ${
                            isCurrentLocal
                              ? 'bg-[var(--selection-bg)] font-semibold text-[var(--accent)]'
                              : 'text-[var(--text-primary)]/90 hover:bg-[var(--binder-hover)]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <FolderOpen
                              className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                              strokeWidth={1.6}
                            />
                            <span className="truncate">
                              {recent.name.replace(/\.scriv$/i, '')}
                            </span>
                          </span>
                          {isCurrentLocal && (
                            <Check
                              className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                              strokeWidth={1.6}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {localError && (
                <p className="rounded-md bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                  {localError}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Binder Root Folders */}
        <div className="space-y-0.5">
          <p className="mb-1.5 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] opacity-80">
            {t.library.binderLibrary}
          </p>
          {primaryRootFolders.map((folder) => (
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

        {trashRootFolders.length > 0 && (
          <div className="space-y-0.5 border-t border-[var(--divider-subtle)] pt-2.5">
            {trashRootFolders.map((folder) => (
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
        )}
      </nav>

      {dragState && (
        <div
          aria-hidden="true"
          style={{
            left: `${dragState.clientX + 12}px`,
            top: `${dragState.clientY - 18}px`,
          }}
          className="pointer-events-none fixed z-50 flex max-w-[200px] items-center gap-2 rounded-md bg-[var(--surface-editor)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-lg ring-1 ring-[var(--accent)]/50"
        >
          <Folder
            className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
            strokeWidth={1.6}
          />
          <span className="truncate">{dragState.label}</span>
        </div>
      )}

      {/* Bottom Bar: Add Root Folder + Settings */}
      <div className="flex shrink-0 items-center justify-between border-t border-[var(--divider)] px-2.5 py-2">
        <button
          type="button"
          onClick={() => setIsNewRootOpen(true)}
          className="flex min-h-[38px] items-center gap-2 rounded-md px-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)] md:min-h-[32px]"
        >
          <FolderPlus
            className="h-4 w-4 text-[var(--accent)]"
            strokeWidth={1.6}
          />
          <span>{t.library.newRootFolder}</span>
        </button>

        <button
          type="button"
          aria-label={t.library.openSettingsAria}
          onClick={() => setSettingsOpen(true)}
          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)] md:min-h-[32px] md:min-w-[32px]"
        >
          <Settings className="h-4 w-4" strokeWidth={1.6} />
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
