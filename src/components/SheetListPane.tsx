import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  CornerLeftUp,
  FilePlus2,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ActiveDragState,
  usePressDragReorder,
} from '../hooks/usePressDragReorder';
import { useI18n } from '../lib/i18n';
import { useScrivStore } from '../store/useScrivStore';
import { AppLocale, BinderItem, DocumentData } from '../types/scrivener';
import {
  ProjectSearchResult,
  SearchMatchField,
  searchProjectDocuments,
} from '../utils/projectSearch';
import {
  findFirstTextSheet,
  findItemByUuid,
  findParentOfItem,
  getFolderAggregateStats,
  getPreviewText,
  getTextStats,
  isInsideTrash,
  isSystemRootFolder,
  normalizeBinderTitle,
} from '../utils/treeUtils';
import {
  ItemActionSheet,
  MoveToFolderDialog,
  TextPromptDialog,
} from './ItemActionDialog';

function formatSheetModifiedDate(
  isoOrRaw: string | undefined,
  locale: AppLocale
): string | null {
  if (!isoOrRaw) return null;
  const parsed = new Date(isoOrRaw);
  if (Number.isNaN(parsed.getTime())) return null;

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const startOfTarget = new Date(
    parsed.getFullYear(),
    parsed.getMonth(),
    parsed.getDate()
  );
  const diffDays = Math.round(
    (startOfToday.getTime() - startOfTarget.getTime()) / 86_400_000
  );

  if (diffDays === 0) {
    return locale === 'ko' ? '오늘' : 'Today';
  }
  if (diffDays === 1) {
    return locale === 'ko' ? '어제' : 'Yesterday';
  }
  if (parsed.getFullYear() === now.getFullYear()) {
    return locale === 'ko'
      ? `${parsed.getMonth() + 1}월 ${parsed.getDate()}일`
      : parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return locale === 'ko'
    ? `${parsed.getFullYear()}.${String(parsed.getMonth() + 1).padStart(2, '0')}.${String(parsed.getDate()).padStart(2, '0')}`
    : parsed.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
}

interface SheetRowProps {
  item: BinderItem;
  parentKey: string;
  isActive: boolean;
  isSecondarySplit?: boolean;
  armedUuid: string | null;
  dragState: ActiveDragState | null;
  documents: Record<string, DocumentData>;
  getItemDragProps: ReturnType<typeof usePressDragReorder>['getItemDragProps'];
  consumeInteractionClick: () => boolean;
  onSelect: () => void;
  onOpenActions: () => void;
}

const SheetRow: React.FC<SheetRowProps> = ({
  item,
  parentKey,
  isActive,
  isSecondarySplit = false,
  armedUuid,
  dragState,
  documents,
  getItemDragProps,
  consumeInteractionClick,
  onSelect,
  onOpenActions,
}) => {
  const { locale, t } = useI18n();

  const isFolder = item.type !== 'Text';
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

  const displayTitle =
    normalizeBinderTitle(item.title, item.type, locale) || t.common.untitled;

  const dragProps = getItemDragProps({
    uuid: item.uuid,
    parentKey,
    label: displayTitle,
  });

  let preview = '';
  let charCount = 0;
  let subLabel = '';

  if (isFolder) {
    const stats = getFolderAggregateStats(item, documents);
    charCount = stats.totalChars;
    const firstSheet = findFirstTextSheet(item);
    const firstContent = firstSheet
      ? documents[firstSheet.uuid]?.content ?? ''
      : '';
    preview =
      getPreviewText(firstContent) ||
      (item.children.length > 0
        ? t.sheets.containsSubitems(item.children.length)
        : t.sheets.emptyFolder);
    subLabel = t.sheets.sheetCountPrefix(stats.sheetCount);
  } else {
    const doc = documents[item.uuid];
    const body = doc?.content ?? '';
    charCount = getTextStats(body).chars;
    preview = getPreviewText(body) || doc?.synopsis || t.sheets.emptyBodyPreview;
  }

  const dateLabel = formatSheetModifiedDate(item.modified, locale);

  return (
    <div
      {...dragProps}
      onClick={() => {
        if (consumeInteractionClick()) return;
        onSelect();
      }}
      className={`group relative block w-full cursor-pointer select-none border-b border-[var(--divider-subtle)] px-4 py-3.5 text-left transition-colors ${
        isDragging
          ? 'bg-[var(--linen-active)] opacity-55 ring-1 ring-inset ring-[var(--accent)]/60'
          : isArmed
            ? 'bg-[var(--linen-active)]/80 ring-1 ring-inset ring-[var(--accent)]/50'
            : isActive
              ? 'bg-[var(--linen-active)]'
              : isSecondarySplit
                ? 'bg-[var(--linen-active)]/55'
                : 'hover:bg-[var(--binder-hover)] active:bg-[var(--binder-active)]'
      }`}
    >
      {isDropBefore && (
        <span
          aria-hidden="true"
          data-testid="sheet-drop-indicator-before"
          className="pointer-events-none absolute inset-x-0 -top-[1px] z-20 h-[2px] bg-[var(--accent)]"
        />
      )}
      {isDropAfter && (
        <span
          aria-hidden="true"
          data-testid="sheet-drop-indicator-after"
          className="pointer-events-none absolute inset-x-0 -bottom-[1px] z-20 h-[2px] bg-[var(--accent)]"
        />
      )}

      {/* Flush-left 3px Mint Accent Bar */}
      {(isActive || isSecondarySplit) && (
        <span
          aria-hidden="true"
          className={`absolute inset-y-0 left-0 w-[3px] ${
            isActive ? 'bg-[var(--accent)]' : 'bg-[var(--accent)]/45'
          }`}
        />
      )}

      {/* Top Row: Title + Date / More Actions */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {isFolder && (
            <Folder
              className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
              strokeWidth={1.6}
            />
          )}
          <h3 className="min-w-0 truncate text-[14.5px] font-medium leading-snug tracking-[-0.005em] text-[var(--text-primary)]">
            {displayTitle}
          </h3>
        </div>

        <div className="relative flex shrink-0 items-center">
          {dateLabel && (
            <span className="hidden text-[11px] text-[var(--text-muted)] transition-opacity md:inline md:group-hover:opacity-0">
              {dateLabel}
            </span>
          )}
          <button
            type="button"
            aria-label={t.sheets.moreMenuAria(displayTitle)}
            onClick={(e) => {
              e.stopPropagation();
              onOpenActions();
            }}
            className="-my-1.5 -mr-2 flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-all hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)] md:absolute md:right-0 md:min-h-[30px] md:min-w-[30px] md:opacity-0 md:group-hover:opacity-100"
          >
            <MoreHorizontal className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* 2-Line Excerpt */}
      <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-[var(--text-secondary)]">
        {preview}
      </p>

      {/* Bottom Monospace Character Count */}
      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] tabular-nums text-[var(--text-muted)]">
        <span>
          {subLabel}
          {t.common.formatCharCount(charCount)}
        </span>
        {dateLabel && <span className="md:hidden">{dateLabel}</span>}
      </div>
    </div>
  );
};

export const SheetListPane: React.FC = () => {
  const { locale, t } = useI18n();
  const binder = useScrivStore((s) => s.binder);
  const documents = useScrivStore((s) => s.documents);
  const storageKind = useScrivStore((s) => s.storageKind);
  const localProjectRoot = useScrivStore((s) => s.localProjectRoot);
  const driveMapping = useScrivStore((s) => s.driveMapping);
  const dropboxMapping = useScrivStore((s) => s.dropboxMapping);
  const selectedFolderId = useScrivStore((s) => s.selectedFolderId);
  const selectedSheetId = useScrivStore((s) => s.selectedSheetId);
  const isSplitView = useScrivStore((s) => s.isSplitView);
  const secondarySheetId = useScrivStore((s) => s.secondarySheetId);
  const isProjectSearchOpen = useScrivStore((s) => s.isProjectSearchOpen);
  const projectSearchQuery = useScrivStore((s) => s.projectSearchQuery);

  const selectFolder = useScrivStore((s) => s.selectFolder);
  const selectSheet = useScrivStore((s) => s.selectSheet);
  const setMobilePane = useScrivStore((s) => s.setMobilePane);
  const setProjectSearchOpen = useScrivStore((s) => s.setProjectSearchOpen);
  const setProjectSearchQuery = useScrivStore((s) => s.setProjectSearchQuery);
  const openInSplitView = useScrivStore((s) => s.openInSplitView);
  const addTextSheet = useScrivStore((s) => s.addTextSheet);
  const addSubfolder = useScrivStore((s) => s.addSubfolder);
  const renameBinderItem = useScrivStore((s) => s.renameBinderItem);
  const deleteBinderItem = useScrivStore((s) => s.deleteBinderItem);
  const reorderBinderItem = useScrivStore((s) => s.reorderBinderItem);
  const moveBinderItemToFolder = useScrivStore((s) => s.moveBinderItemToFolder);
  const restoreBinderItemFromTrash = useScrivStore(
    (s) => s.restoreBinderItemFromTrash
  );
  const emptyTrash = useScrivStore((s) => s.emptyTrash);

  const [actionItem, setActionItem] = useState<BinderItem | null>(null);
  const [renameItem, setRenameItem] = useState<BinderItem | null>(null);
  const [moveTargetItem, setMoveTargetItem] = useState<BinderItem | null>(null);
  const [isNewFolderOpen, setIsNewFolderOpen] = useState(false);
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [includeTrashInSearch, setIncludeTrashInSearch] = useState(false);
  const [canUseSplitView, setCanUseSplitView] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  const searchInputRef = useRef<HTMLInputElement>(null);
  const addMenuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsAddMenuOpen(false);
  }, [selectedFolderId]);

  useEffect(() => {
    if (!isAddMenuOpen) return;

    const handleOutsidePointer = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        addMenuContainerRef.current &&
        target &&
        !addMenuContainerRef.current.contains(target)
      ) {
        setIsAddMenuOpen(false);
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsidePointer);
    document.addEventListener('touchstart', handleOutsidePointer);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer);
      document.removeEventListener('touchstart', handleOutsidePointer);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isAddMenuOpen]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(min-width: 768px)');
    const update = () => setCanUseSplitView(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (isProjectSearchOpen) {
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }, 30);
      return () => clearTimeout(timer);
    }
  }, [isProjectSearchOpen]);

  const {
    containerRef,
    armedUuid,
    dragState,
    getItemDragProps,
    consumeInteractionClick,
  } = usePressDragReorder({
    onReorder: reorderBinderItem,
  });

  const hasOpenProject = Boolean(
    driveMapping ||
      dropboxMapping ||
      (storageKind === 'local' && localProjectRoot)
  );
  const currentFolder =
    findItemByUuid(binder, selectedFolderId) ?? binder[0] ?? null;
  const parentFolder = currentFolder
    ? findParentOfItem(binder, currentFolder.uuid)
    : null;
  const viewingTrash = currentFolder
    ? isInsideTrash(binder, currentFolder.uuid)
    : false;
  const canManageCurrentFolder = Boolean(
    currentFolder && !isSystemRootFolder(currentFolder.type)
  );

  const folderStats = useMemo(
    () =>
      currentFolder
        ? getFolderAggregateStats(currentFolder, documents)
        : { sheetCount: 0, totalChars: 0 },
    [currentFolder, documents]
  );

  const formatFolderDisplayTitle = (folder: BinderItem | null): string => {
    if (!folder) return t.sheets.documentListTitle;
    if (!hasOpenProject && isSystemRootFolder(folder.type)) {
      return t.library.emptySystemFolderTitle(folder.type, folder.title);
    }
    return normalizeBinderTitle(folder.title, folder.type, locale);
  };

  const items = currentFolder?.children ?? [];
  const parentKey = currentFolder?.uuid ?? '__sheets__';

  const isSearchingWithQuery =
    isProjectSearchOpen && projectSearchQuery.trim().length > 0;

  const searchResults = useMemo<ProjectSearchResult[]>(
    () =>
      isSearchingWithQuery
        ? searchProjectDocuments({
            binder,
            documents,
            query: projectSearchQuery,
            includeTrash: includeTrashInSearch,
          })
        : [],
    [
      isSearchingWithQuery,
      binder,
      documents,
      projectSearchQuery,
      includeTrashInSearch,
    ]
  );

  const formatFieldBadge = (field: SearchMatchField): string => {
    if (field === 'title') return t.sheets.searchFieldTitle;
    if (field === 'content') return t.sheets.searchFieldContent;
    if (field === 'synopsis') return t.sheets.searchFieldSynopsis;
    return t.sheets.searchFieldNotes;
  };

  const handleCreateSheet = () => {
    if (!currentFolder || viewingTrash) return;
    const newUuid = addTextSheet(currentFolder.uuid, t.common.untitledSheet);
    if (newUuid) {
      selectSheet(newUuid, true);
    }
  };

  const handleSelectSearchResult = (res: ProjectSearchResult) => {
    if (res.itemType === 'Text') {
      if (res.parentFolderUuid) {
        selectFolder(res.parentFolderUuid, false);
      }
      selectSheet(res.uuid, true);
    } else {
      selectFolder(res.uuid, false);
      setProjectSearchOpen(false);
    }
  };

  return (
    <section className="flex h-full w-full flex-col bg-[var(--surface-sheets)] text-[var(--text-primary)]">
      {/* Top Linen Folder Header */}
      <header className="shrink-0 border-b border-[var(--divider)] px-4 pb-3 pt-4 md:pt-5">
        <div className="flex items-center gap-1.5">
          {/* Mobile Back to Pane 1 (Library) button */}
          <button
            type="button"
            onClick={() => setMobilePane('library')}
            aria-label={t.sheets.openLibraryAria}
            className="-ml-1.5 flex min-h-[40px] min-w-[36px] items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--binder-hover)] md:hidden"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={1.6} />
          </button>

          <div className="min-w-0 flex-1">
            {parentFolder && (
              <button
                type="button"
                onClick={() => selectFolder(parentFolder.uuid, false)}
                className="mb-0.5 inline-flex items-center gap-1 rounded px-0.5 text-[11.5px] text-[var(--text-muted)] transition-colors hover:text-[var(--accent)]"
              >
                <CornerLeftUp className="h-3 w-3" strokeWidth={1.6} />
                <span className="truncate">
                  {formatFolderDisplayTitle(parentFolder)}
                </span>
              </button>
            )}
            <h2 className="truncate text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
              {formatFolderDisplayTitle(currentFolder)}
            </h2>
          </div>

          {currentFolder?.type === 'TrashFolder' && items.length > 0 && (
            <button
              type="button"
              onClick={emptyTrash}
              className="flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-500/10 md:min-h-[30px] dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span>{t.sheets.emptyTrashButton}</span>
            </button>
          )}

          {/* Single [+] Button with Unified Dropdown Menu (새 텍스트 / 새 폴더 + 현재 폴더 관리) */}
          {(!viewingTrash || canManageCurrentFolder) && (
            <div ref={addMenuContainerRef} className="relative shrink-0">
              <button
                type="button"
                data-testid="sheet-list-add-menu-btn"
                aria-label={t.sheets.addMenuAria}
                title={t.sheets.addMenuTitle}
                aria-haspopup="menu"
                aria-expanded={isAddMenuOpen}
                onClick={() => setIsAddMenuOpen((prev) => !prev)}
                className={`flex min-h-[36px] min-w-[34px] items-center justify-center rounded-md transition-colors md:min-h-[30px] md:min-w-[30px] ${
                  isAddMenuOpen
                    ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {viewingTrash ? (
                  <MoreHorizontal className="h-4 w-4" strokeWidth={1.6} />
                ) : (
                  <Plus className="h-4 w-4" strokeWidth={1.7} />
                )}
              </button>

              {isAddMenuOpen && (
                <div
                  role="menu"
                  data-testid="sheet-list-add-menu"
                  className="absolute right-0 top-full z-30 mt-1.5 min-w-[168px] origin-top-right rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)] p-1 shadow-lg"
                >
                  {!viewingTrash && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="sheet-list-add-text-item"
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          handleCreateSheet();
                        }}
                        className="flex min-h-[36px] w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)] md:min-h-[32px]"
                      >
                        <FilePlus2
                          className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                          strokeWidth={1.6}
                        />
                        <span>{t.sheets.newTextMenuItem}</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        data-testid="sheet-list-add-folder-item"
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          setIsNewFolderOpen(true);
                        }}
                        className="flex min-h-[36px] w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)] md:min-h-[32px]"
                      >
                        <FolderPlus
                          className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                          strokeWidth={1.6}
                        />
                        <span>{t.sheets.newFolderMenuItem}</span>
                      </button>
                    </>
                  )}

                  {canManageCurrentFolder && currentFolder && (
                    <>
                      {!viewingTrash && (
                        <div className="my-1 h-px bg-[var(--divider)]" />
                      )}

                      {viewingTrash && (
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="sheet-list-restore-folder-item"
                          onClick={() => {
                            setIsAddMenuOpen(false);
                            restoreBinderItemFromTrash(currentFolder.uuid);
                          }}
                          className="flex min-h-[36px] w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--selection-bg)] md:min-h-[32px]"
                        >
                          <RotateCcw
                            className="h-3.5 w-3.5 shrink-0"
                            strokeWidth={1.6}
                          />
                          <span>{t.itemAction.restoreToDraft}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        role="menuitem"
                        data-testid="sheet-list-rename-folder-item"
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          setRenameItem(currentFolder);
                        }}
                        className="flex min-h-[36px] w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)] md:min-h-[32px]"
                      >
                        <Pencil
                          className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                          strokeWidth={1.6}
                        />
                        <span>{t.sheets.renameCurrentFolderMenuItem}</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        data-testid="sheet-list-move-folder-item"
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          setMoveTargetItem(currentFolder);
                        }}
                        className="flex min-h-[36px] w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)] md:min-h-[32px]"
                      >
                        <FolderInput
                          className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                          strokeWidth={1.6}
                        />
                        <span>
                          {viewingTrash
                            ? t.itemAction.restoreToFolder
                            : t.sheets.moveCurrentFolderMenuItem}
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        data-testid="sheet-list-trash-folder-item"
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          deleteBinderItem(currentFolder.uuid);
                        }}
                        className="flex min-h-[36px] w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] font-medium text-rose-600 transition-colors hover:bg-rose-500/10 md:min-h-[32px] dark:text-rose-400"
                      >
                        <Trash2
                          className="h-3.5 w-3.5 shrink-0"
                          strokeWidth={1.6}
                        />
                        <span>
                          {viewingTrash
                            ? t.itemAction.deletePermanent
                            : t.sheets.trashCurrentFolderMenuItem}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sheet / Project Search Box + Aggregate Folder Stats */}
        {isProjectSearchOpen ? (
          <div className="mt-3 space-y-2">
            <div className="flex items-center gap-2 rounded-md border border-[var(--divider)] bg-[var(--surface-editor)] px-2.5 py-1.5 transition focus-within:border-[var(--accent)] focus-within:ring-1 focus-within:ring-[var(--accent)]/35">
              <Search
                className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                strokeWidth={1.6}
              />
              <input
                ref={searchInputRef}
                type="text"
                data-testid="project-search-input"
                value={projectSearchQuery}
                onChange={(e) => setProjectSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setProjectSearchOpen(false);
                  }
                }}
                placeholder={t.sheets.searchProjectPlaceholder}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
              />
              <button
                type="button"
                data-testid="toggle-project-search-btn"
                aria-label={t.common.close}
                onClick={() => {
                  if (projectSearchQuery) {
                    setProjectSearchQuery('');
                    searchInputRef.current?.focus();
                  } else {
                    setProjectSearchOpen(false);
                  }
                }}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>
            </div>

            <div className="flex items-center justify-between px-0.5">
              <button
                type="button"
                role="switch"
                aria-checked={includeTrashInSearch}
                onClick={() => setIncludeTrashInSearch((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  includeTrashInSearch
                    ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--binder-hover)]'
                }`}
              >
                <Trash2 className="h-3 w-3" strokeWidth={1.6} />
                <span>{t.sheets.includeTrashLabel}</span>
              </button>

              {isSearchingWithQuery && (
                <span
                  data-testid="project-search-result-count"
                  className="text-[11px] tabular-nums text-[var(--text-muted)]"
                >
                  {t.sheets.searchResultCount(searchResults.length)}
                </span>
              )}
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              data-testid="toggle-project-search-btn"
              aria-label={t.sheets.searchProjectAria}
              title={t.sheets.searchProjectTitle}
              onClick={() => {
                setIsAddMenuOpen(false);
                setProjectSearchOpen(true);
              }}
              className="mt-3 flex w-full items-center gap-2 rounded-md border border-[var(--divider)] bg-[var(--surface-editor)] px-2.5 py-1.5 text-left text-[13px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-secondary)]"
            >
              <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
              <span className="truncate">{t.sheets.searchTriggerPlaceholder}</span>
            </button>

            <p className="mt-2 text-[11px] tabular-nums text-[var(--text-muted)]">
              {t.sheets.folderSummary(
                folderStats.sheetCount,
                folderStats.totalChars
              )}
            </p>
          </>
        )}
      </header>

      {/* Sheet & Subfolder List OR Integrated Search Results */}
      <div
        ref={(el) => {
          containerRef.current = el;
        }}
        className="flex-1 overflow-y-auto pb-10 md:pb-4"
      >
        {isSearchingWithQuery ? (
          searchResults.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                {t.sheets.noSearchResults}
              </p>
            </div>
          ) : (
            <div data-testid="project-search-results">
              {searchResults.map((res) => {
                const isSelected = res.uuid === selectedSheetId;
                return (
                  <button
                    key={res.uuid}
                    type="button"
                    data-testid={`project-search-hit-${res.uuid}`}
                    onClick={() => handleSelectSearchResult(res)}
                    className={`group relative flex w-full flex-col items-start border-b border-[var(--divider-subtle)] px-4 py-3.5 text-left transition-colors ${
                      isSelected
                        ? 'bg-[var(--linen-active)]'
                        : 'hover:bg-[var(--binder-hover)] active:bg-[var(--binder-active)]'
                    }`}
                  >
                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 w-[3px] bg-[var(--accent)]"
                      />
                    )}

                    {/* Folder Breadcrumb + Trash indicator */}
                    <div className="mb-1 flex w-full items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                      <span className="truncate">
                        {res.folderTrail.join(' › ')}
                      </span>
                      {res.inTrash && (
                        <span className="shrink-0 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-400">
                          {t.sheets.inTrashBadge}
                        </span>
                      )}
                    </div>

                    {/* Title */}
                    <div className="flex w-full items-center gap-2">
                      {res.itemType === 'Text' ? (
                        <FileText
                          className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                          strokeWidth={1.6}
                        />
                      ) : (
                        <Folder
                          className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                          strokeWidth={1.6}
                        />
                      )}
                      <span className="truncate text-[14.5px] font-medium text-[var(--text-primary)]">
                        {res.title || t.common.untitled}
                      </span>
                    </div>

                    {/* Context Snippet with highlighted match */}
                    <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-snug text-[var(--text-secondary)]">
                      <span>{res.snippet.prefix}</span>
                      <mark className="rounded-sm bg-[var(--selection-bg)] px-0.5 font-medium text-[var(--accent)]">
                        {res.snippet.match}
                      </mark>
                      <span>{res.snippet.suffix}</span>
                    </p>

                    {/* Field Badges & Match Count */}
                    <div className="mt-2 flex w-full flex-wrap items-center gap-1">
                      {res.matchedFields.map((f) => (
                        <span
                          key={f}
                          className="rounded border border-[var(--divider)] bg-[var(--surface-editor)] px-1.5 py-px text-[10px] font-medium text-[var(--text-secondary)]"
                        >
                          {formatFieldBadge(f)}
                        </span>
                      ))}
                      <span className="ml-auto text-[10.5px] tabular-nums text-[var(--text-muted)]">
                        {t.sheets.matchCountBadge(res.totalMatches)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )
        ) : items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-[14.5px] font-medium text-[var(--text-secondary)]">
              {viewingTrash
                ? t.sheets.trashIsEmpty
                : t.sheets.noDocumentsInFolder}
            </p>
            {!viewingTrash && (
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
                {t.sheets.emptyFolderGuide}
              </p>
            )}
          </div>
        ) : (
          <div>
            {items.map((item) => (
              <SheetRow
                key={item.uuid}
                item={item}
                parentKey={parentKey}
                isActive={item.uuid === selectedSheetId}
                isSecondarySplit={
                  canUseSplitView &&
                  isSplitView &&
                  item.uuid === secondarySheetId &&
                  item.uuid !== selectedSheetId
                }
                armedUuid={armedUuid}
                dragState={dragState}
                documents={documents}
                getItemDragProps={getItemDragProps}
                consumeInteractionClick={consumeInteractionClick}
                onSelect={() => {
                  if (item.type === 'Text') {
                    selectSheet(item.uuid, true);
                  } else {
                    selectFolder(item.uuid, false);
                  }
                }}
                onOpenActions={() => setActionItem(item)}
              />
            ))}
          </div>
        )}
      </div>

      {dragState && (
        <div
          aria-hidden="true"
          style={{
            left: `${dragState.clientX + 12}px`,
            top: `${dragState.clientY - 18}px`,
          }}
          className="pointer-events-none fixed z-50 flex max-w-[220px] items-center gap-2 rounded-md bg-[var(--surface-editor)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-lg ring-1 ring-[var(--accent)]/50"
        >
          <FileText
            className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
            strokeWidth={1.6}
          />
          <span className="truncate">{dragState.label}</span>
        </div>
      )}

      {/* More Action Sheet (Rename, Move to Folder, Restore from Trash, Open in Split View, Delete) */}
      <ItemActionSheet
        item={actionItem}
        inTrash={actionItem ? isInsideTrash(binder, actionItem.uuid) : false}
        canDelete={true}
        canOpenInSplitView={canUseSplitView}
        onClose={() => setActionItem(null)}
        onRequestRename={(target) => setRenameItem(target)}
        onRequestMoveToFolder={(target) => setMoveTargetItem(target)}
        onRestoreToDraft={(target) => {
          restoreBinderItemFromTrash(target.uuid);
        }}
        onOpenInSplitView={(target) => {
          openInSplitView(target.uuid);
        }}
        onDelete={(target) => deleteBinderItem(target.uuid)}
      />

      {/* Move to Another Folder / Restore to Chosen Folder Modal */}
      <MoveToFolderDialog
        item={moveTargetItem}
        binder={binder}
        hasOpenProject={hasOpenProject}
        onClose={() => setMoveTargetItem(null)}
        onSelectDestination={(destFolderUuid) => {
          if (moveTargetItem) {
            moveBinderItemToFolder(moveTargetItem.uuid, destFolderUuid);
          }
        }}
      />

      {/* Rename Modal */}
      <TextPromptDialog
        open={Boolean(renameItem)}
        title={
          renameItem && renameItem.type !== 'Text'
            ? t.library.renameFolderTitle
            : t.sheets.renameItemTitle
        }
        initialValue={renameItem?.title ?? ''}
        confirmLabel={t.common.save}
        onClose={() => setRenameItem(null)}
        onConfirm={(nextTitle) => {
          if (renameItem) {
            renameBinderItem(renameItem.uuid, nextTitle);
          }
        }}
      />

      {/* New Subfolder Modal */}
      <TextPromptDialog
        open={isNewFolderOpen}
        title={t.sheets.addSubfolderTitle}
        placeholder={t.sheets.folderNamePlaceholder}
        initialValue={t.common.newFolder}
        confirmLabel={t.common.add}
        onClose={() => setIsNewFolderOpen(false)}
        onConfirm={(title) => {
          if (currentFolder) {
            addSubfolder(currentFolder.uuid, title);
          }
        }}
      />
    </section>
  );
};
