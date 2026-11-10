import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  CornerLeftUp,
  FilePlus2,
  FileText,
  Folder,
  FolderPlus,
  MoreHorizontal,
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
import { BinderItem, DocumentData } from '../types/scrivener';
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
} from '../utils/treeUtils';
import {
  ItemActionSheet,
  MoveToFolderDialog,
  TextPromptDialog,
} from './ItemActionDialog';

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
  const { t } = useI18n();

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

  const dragProps = getItemDragProps({
    uuid: item.uuid,
    parentKey,
    label: item.title || t.common.untitled,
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

  return (
    <div
      {...dragProps}
      onClick={() => {
        if (consumeInteractionClick()) return;
        onSelect();
      }}
      className={`group relative flex cursor-pointer select-none items-start gap-3 rounded-xl px-4 py-3.5 transition-all ${
        isDragging
          ? 'bg-[var(--selection-bg)] opacity-55 ring-2 ring-[var(--accent)]/60'
          : isArmed
            ? 'scale-[0.99] bg-[var(--selection-bg)]/80 ring-1 ring-[var(--accent)]/50'
            : isActive
              ? 'bg-[var(--selection-bg)]'
              : isSecondarySplit
                ? 'bg-[var(--selection-bg)]/50'
                : 'hover:bg-black/[0.03] active:bg-black/[0.05] dark:hover:bg-white/[0.035]'
      }`}
    >
      {isDropBefore && (
        <span
          aria-hidden="true"
          data-testid="sheet-drop-indicator-before"
          className="pointer-events-none absolute inset-x-2 -top-[1px] z-20 h-[2px] rounded-full bg-[var(--accent)]"
        />
      )}
      {isDropAfter && (
        <span
          aria-hidden="true"
          data-testid="sheet-drop-indicator-after"
          className="pointer-events-none absolute inset-x-2 -bottom-[1px] z-20 h-[2px] rounded-full bg-[var(--accent)]"
        />
      )}

      {/* Ulysses-style minimal left accent indicator */}
      {(isActive || isSecondarySplit) && (
        <span
          aria-hidden="true"
          className={`absolute bottom-3 left-1 top-3 w-[3px] rounded-full ${
            isActive ? 'bg-[var(--accent)]' : 'bg-[var(--accent)]/45'
          }`}
        />
      )}

      <div className="mt-0.5 shrink-0 text-[var(--text-muted)]">
        {isFolder ? (
          <Folder className="h-4 w-4 text-[var(--accent)]/85" />
        ) : (
          <FileText
            className={`h-4 w-4 ${
              isActive || isSecondarySplit
                ? 'text-[var(--accent)]'
                : 'text-[var(--text-muted)]'
            }`}
          />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <h3
            className={`truncate text-[14.5px] leading-snug ${
              isActive
                ? 'font-semibold text-[var(--text-primary)]'
                : 'font-medium text-[var(--text-primary)]'
            }`}
          >
            {item.title || t.common.untitled}
          </h3>
        </div>

        <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          {preview}
        </p>

        <p className="mt-1.5 text-[11px] tabular-nums text-[var(--text-muted)]">
          {subLabel}
          {t.common.formatCharCount(charCount)}
        </p>
      </div>

      {/* Right-side More Menu button with >= 44x44px hit target */}
      <button
        type="button"
        aria-label={t.sheets.moreMenuAria(item.title || t.common.untitled)}
        onClick={(e) => {
          e.stopPropagation();
          onOpenActions();
        }}
        className="-mr-2 -mt-1 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] md:opacity-0 md:group-hover:opacity-100 dark:hover:bg-white/[0.06]"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
    </div>
  );
};

export const SheetListPane: React.FC = () => {
  const { t } = useI18n();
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
  const [includeTrashInSearch, setIncludeTrashInSearch] = useState(false);
  const [canUseSplitView, setCanUseSplitView] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  const searchInputRef = useRef<HTMLInputElement>(null);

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

  const formatFolderDisplayTitle = (folder: BinderItem | null): string => {
    if (!folder) return t.sheets.documentListTitle;
    if (!hasOpenProject && isSystemRootFolder(folder.type)) {
      return t.library.emptySystemFolderTitle(folder.type, folder.title);
    }
    return folder.title;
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
      {/* Top Folder Header */}
      <div className="shrink-0 px-4 pb-2 pt-3.5 md:pt-4">
        <div className="flex items-center gap-1">
          {/* Mobile Back to Pane 1 (Library) button */}
          <button
            type="button"
            onClick={() => setMobilePane('library')}
            aria-label={t.sheets.openLibraryAria}
            className="-ml-2 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] md:hidden dark:hover:bg-white/[0.05]"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1">
            {parentFolder && (
              <button
                type="button"
                onClick={() => selectFolder(parentFolder.uuid, false)}
                className="mb-0.5 inline-flex min-h-[32px] items-center gap-1 rounded-md px-1 text-xs text-[var(--text-muted)] transition-colors hover:text-[var(--accent)]"
              >
                <CornerLeftUp className="h-3 w-3" />
                <span className="truncate">
                  {formatFolderDisplayTitle(parentFolder)}
                </span>
              </button>
            )}
            <h2 className="truncate px-1 text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
              {formatFolderDisplayTitle(currentFolder)}
            </h2>
          </div>

          {/* Current non-system folder actions (allows managing custom root folders as well) */}
          {currentFolder && !isSystemRootFolder(currentFolder.type) && (
            <button
              type="button"
              aria-label={t.sheets.currentFolderActionsAria}
              title={t.sheets.currentFolderActionsAria}
              onClick={() => setActionItem(currentFolder)}
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          )}

          {/* Project-wide Integrated Search Toggle Button */}
          <button
            type="button"
            data-testid="toggle-project-search-btn"
            aria-label={t.sheets.searchProjectAria}
            title={t.sheets.searchProjectTitle}
            onClick={() => setProjectSearchOpen(!isProjectSearchOpen)}
            className={`flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl transition-colors ${
              isProjectSearchOpen
                ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]'
            }`}
          >
            <Search className="h-4 w-4" />
          </button>

          {currentFolder?.type === 'TrashFolder' && items.length > 0 && (
            <button
              type="button"
              onClick={emptyTrash}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-500/10 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t.sheets.emptyTrashButton}</span>
            </button>
          )}
        </div>

        {/* Expandable Project-wide Search Bar */}
        {isProjectSearchOpen ? (
          <div className="mt-2.5 space-y-2">
            <div className="flex items-center gap-2 rounded-xl bg-black/[0.045] px-3 py-2 ring-1 ring-transparent transition focus-within:ring-[var(--accent)] dark:bg-white/[0.06]">
              <Search className="h-4 w-4 shrink-0 text-[var(--accent)]" />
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
                aria-label={t.common.close}
                onClick={() => {
                  if (projectSearchQuery) {
                    setProjectSearchQuery('');
                    searchInputRef.current?.focus();
                  } else {
                    setProjectSearchOpen(false);
                  }
                }}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-black/10 hover:text-[var(--text-primary)] dark:hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                role="switch"
                aria-checked={includeTrashInSearch}
                onClick={() => setIncludeTrashInSearch((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                  includeTrashInSearch
                    ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                }`}
              >
                <Trash2 className="h-3 w-3" />
                <span>{t.sheets.includeTrashLabel}</span>
              </button>

              {isSearchingWithQuery && (
                <span
                  data-testid="project-search-result-count"
                  className="text-[11px] font-medium tabular-nums text-[var(--text-muted)]"
                >
                  {t.sheets.searchResultCount(searchResults.length)}
                </span>
              )}
            </div>
          </div>
        ) : (
          /* Action Toolbar: [+ 새 텍스트] & [+ 새 폴더] */
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={viewingTrash}
              onClick={handleCreateSheet}
              title={
                viewingTrash
                  ? t.sheets.cannotAddTextInTrash
                  : t.sheets.addNewTextTitle
              }
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-black/[0.04] px-3 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-black/[0.07] active:bg-black/[0.1] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white/[0.05] dark:hover:bg-white/[0.09]"
            >
              <FilePlus2 className="h-4 w-4 text-[var(--accent)]" />
              <span>{t.sheets.newTextButton}</span>
            </button>

            <button
              type="button"
              disabled={viewingTrash}
              onClick={() => setIsNewFolderOpen(true)}
              title={
                viewingTrash
                  ? t.sheets.cannotAddFolderInTrash
                  : t.sheets.addNewFolderTitle
              }
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-black/[0.04] px-3 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-black/[0.07] active:bg-black/[0.1] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white/[0.05] dark:hover:bg-white/[0.09]"
            >
              <FolderPlus className="h-4 w-4 text-[var(--accent)]" />
              <span>{t.sheets.newFolderButton}</span>
            </button>
          </div>
        )}
      </div>

      {/* Sheet & Subfolder List OR Integrated Search Results */}
      <div
        ref={(el) => {
          containerRef.current = el;
        }}
        className="flex-1 overflow-y-auto px-2.5 pb-8 pt-2"
      >
        {isSearchingWithQuery ? (
          searchResults.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                {t.sheets.noSearchResults}
              </p>
            </div>
          ) : (
            <div
              data-testid="project-search-results"
              className="divide-y divide-[var(--divider)]"
            >
              {searchResults.map((res) => {
                const isSelected = res.uuid === selectedSheetId;
                return (
                  <button
                    key={res.uuid}
                    type="button"
                    data-testid={`project-search-hit-${res.uuid}`}
                    onClick={() => handleSelectSearchResult(res)}
                    className={`group relative flex w-full flex-col items-start rounded-xl px-4 py-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-[var(--selection-bg)]'
                        : 'hover:bg-black/[0.03] active:bg-black/[0.05] dark:hover:bg-white/[0.035]'
                    }`}
                  >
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
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      ) : (
                        <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      )}
                      <span className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                        {res.title || t.common.untitled}
                      </span>
                    </div>

                    {/* Context Snippet with highlighted match */}
                    <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                      <span>{res.snippet.prefix}</span>
                      <mark className="rounded bg-[var(--selection-bg)] px-0.5 font-semibold text-[var(--accent)]">
                        {res.snippet.match}
                      </mark>
                      <span>{res.snippet.suffix}</span>
                    </p>

                    {/* Field Badges & Match Count */}
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {res.matchedFields.map((f) => (
                        <span
                          key={f}
                          className="rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] dark:bg-white/[0.07]"
                        >
                          {formatFieldBadge(f)}
                        </span>
                      ))}
                      <span className="ml-auto text-[10px] tabular-nums text-[var(--text-muted)]">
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
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              {viewingTrash
                ? t.sheets.trashIsEmpty
                : t.sheets.noDocumentsInFolder}
            </p>
            {!viewingTrash && (
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                {t.sheets.emptyFolderGuide}
              </p>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[var(--divider)]">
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
          className="pointer-events-none fixed z-50 flex max-w-[220px] items-center gap-2 rounded-xl bg-[var(--surface-editor)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-lg ring-1 ring-[var(--accent)]/50"
        >
          <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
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
        title={t.sheets.renameItemTitle}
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
