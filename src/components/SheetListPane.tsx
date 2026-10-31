import React, { useState } from 'react';
import {
  ChevronLeft,
  CornerLeftUp,
  FilePlus2,
  FileText,
  Folder,
  FolderPlus,
  MoreHorizontal,
  Trash2,
} from 'lucide-react';
import { useScrivStore } from '../store/useScrivStore';
import { BinderItem, DocumentData } from '../types/scrivener';
import {
  findFirstTextSheet,
  findItemByUuid,
  findParentOfItem,
  getFolderAggregateStats,
  getPreviewText,
  getTextStats,
  isInsideTrash,
} from '../utils/treeUtils';
import { useLongPress } from '../hooks/useLongPress';
import { ItemActionSheet, TextPromptDialog } from './ItemActionDialog';

interface SheetRowProps {
  item: BinderItem;
  isActive: boolean;
  documents: Record<string, DocumentData>;
  onSelect: () => void;
  onOpenActions: () => void;
}

const SheetRow: React.FC<SheetRowProps> = ({
  item,
  isActive,
  documents,
  onSelect,
  onOpenActions,
}) => {
  const { handlers, consumeLongPressFlag } = useLongPress(() => {
    onOpenActions();
  });

  const isFolder = item.type !== 'Text';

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
        ? `하위 항목 ${item.children.length}개 포함`
        : '비어 있는 폴더');
    subLabel = `시트 ${stats.sheetCount}개 · `;
  } else {
    const doc = documents[item.uuid];
    const body = doc?.content ?? '';
    charCount = getTextStats(body).chars;
    preview = getPreviewText(body) || doc?.synopsis || '본문이 비어 있습니다.';
  }

  return (
    <div
      {...handlers}
      onClick={() => {
        if (consumeLongPressFlag()) return;
        onSelect();
      }}
      className={`group relative flex cursor-pointer items-start gap-3 rounded-xl px-4 py-3.5 transition-colors ${
        isActive
          ? 'bg-[var(--selection-bg)]'
          : 'hover:bg-black/[0.03] active:bg-black/[0.05] dark:hover:bg-white/[0.035]'
      }`}
    >
      {/* Ulysses-style minimal left accent indicator */}
      {isActive && (
        <span
          aria-hidden="true"
          className="absolute bottom-3 left-1 top-3 w-[3px] rounded-full bg-[var(--accent)]"
        />
      )}

      <div className="mt-0.5 shrink-0 text-[var(--text-muted)]">
        {isFolder ? (
          <Folder className="h-4 w-4 text-[var(--accent)]/85" />
        ) : (
          <FileText
            className={`h-4 w-4 ${
              isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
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
            {item.title || '제목 없음'}
          </h3>
        </div>

        <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          {preview}
        </p>

        <p className="mt-1.5 text-[11px] tabular-nums text-[var(--text-muted)]">
          {subLabel}
          {charCount.toLocaleString('ko-KR')}자
        </p>
      </div>

      {/* Right-side More Menu button with >= 44x44px hit target */}
      <button
        type="button"
        aria-label={`${item.title} 더보기 메뉴`}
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
  const binder = useScrivStore((s) => s.binder);
  const documents = useScrivStore((s) => s.documents);
  const selectedFolderId = useScrivStore((s) => s.selectedFolderId);
  const selectedSheetId = useScrivStore((s) => s.selectedSheetId);
  const selectFolder = useScrivStore((s) => s.selectFolder);
  const selectSheet = useScrivStore((s) => s.selectSheet);
  const setMobilePane = useScrivStore((s) => s.setMobilePane);
  const addTextSheet = useScrivStore((s) => s.addTextSheet);
  const addSubfolder = useScrivStore((s) => s.addSubfolder);
  const renameBinderItem = useScrivStore((s) => s.renameBinderItem);
  const deleteBinderItem = useScrivStore((s) => s.deleteBinderItem);
  const moveBinderItem = useScrivStore((s) => s.moveBinderItem);
  const emptyTrash = useScrivStore((s) => s.emptyTrash);

  const [actionItem, setActionItem] = useState<BinderItem | null>(null);
  const [renameItem, setRenameItem] = useState<BinderItem | null>(null);
  const [isNewFolderOpen, setIsNewFolderOpen] = useState(false);

  const currentFolder =
    findItemByUuid(binder, selectedFolderId) ?? binder[0] ?? null;
  const parentFolder = currentFolder
    ? findParentOfItem(binder, currentFolder.uuid)
    : null;
  const viewingTrash = currentFolder
    ? isInsideTrash(binder, currentFolder.uuid)
    : false;

  const items = currentFolder?.children ?? [];

  const activeIndexInList = actionItem
    ? items.findIndex((i) => i.uuid === actionItem.uuid)
    : -1;
  const canMoveUp = activeIndexInList > 0;
  const canMoveDown =
    activeIndexInList !== -1 && activeIndexInList < items.length - 1;

  const handleCreateSheet = () => {
    if (!currentFolder || viewingTrash) return;
    const newUuid = addTextSheet(currentFolder.uuid, '제목 없는 시트');
    if (newUuid) {
      selectSheet(newUuid, true);
    }
  };

  return (
    <section className="flex h-full w-full flex-col bg-[var(--surface-sheets)] text-[var(--text-primary)]">
      {/* Top Folder Header */}
      <div className="px-4 pb-2 pt-4">
        <div className="flex items-center gap-1">
          {/* Mobile Back to Pane 1 (Library) button */}
          <button
            type="button"
            onClick={() => setMobilePane('library')}
            aria-label="라이브러리 열기"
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
                <span className="truncate">{parentFolder.title}</span>
              </button>
            )}
            <h2 className="truncate px-1 text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
              {currentFolder?.title ?? '문서 목록'}
            </h2>
          </div>

          {currentFolder?.type === 'TrashFolder' && items.length > 0 && (
            <button
              type="button"
              onClick={emptyTrash}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-500/10 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>비우기</span>
            </button>
          )}
        </div>

        {/* Action Toolbar: [+ 새 텍스트] & [+ 새 폴더] */}
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={viewingTrash}
            onClick={handleCreateSheet}
            title={
              viewingTrash
                ? '휴지통 내부에서는 새 텍스트를 추가할 수 없습니다'
                : '새 텍스트 추가'
            }
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-black/[0.04] px-3 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-black/[0.07] active:bg-black/[0.1] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white/[0.05] dark:hover:bg-white/[0.09]"
          >
            <FilePlus2 className="h-4 w-4 text-[var(--accent)]" />
            <span>+ 새 텍스트</span>
          </button>

          <button
            type="button"
            disabled={viewingTrash}
            onClick={() => setIsNewFolderOpen(true)}
            title={
              viewingTrash
                ? '휴지통 내부에서는 새 폴더를 추가할 수 없습니다'
                : '새 폴더 추가'
            }
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-black/[0.04] px-3 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-black/[0.07] active:bg-black/[0.1] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white/[0.05] dark:hover:bg-white/[0.09]"
          >
            <FolderPlus className="h-4 w-4 text-[var(--accent)]" />
            <span>+ 새 폴더</span>
          </button>
        </div>
      </div>

      {/* Sheet & Subfolder List */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-6 pt-2">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              {viewingTrash
                ? '휴지통이 비어 있습니다'
                : '이 폴더에 문서가 없습니다'}
            </p>
            {!viewingTrash && (
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                상단의 [+ 새 텍스트] 또는 [+ 새 폴더] 버튼을 눌러 집필을
                시작하세요.
              </p>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[var(--divider)]">
            {items.map((item) => (
              <SheetRow
                key={item.uuid}
                item={item}
                isActive={item.uuid === selectedSheetId}
                documents={documents}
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

      {/* Long Press / More Action Sheet */}
      <ItemActionSheet
        item={actionItem}
        inTrash={actionItem ? isInsideTrash(binder, actionItem.uuid) : false}
        canMoveUp={canMoveUp}
        canMoveDown={canMoveDown}
        canDelete={true}
        onClose={() => setActionItem(null)}
        onRequestRename={(target) => setRenameItem(target)}
        onMoveUp={(target) => moveBinderItem(target.uuid, 'up')}
        onMoveDown={(target) => moveBinderItem(target.uuid, 'down')}
        onDelete={(target) => deleteBinderItem(target.uuid)}
      />

      {/* Rename Modal */}
      <TextPromptDialog
        open={Boolean(renameItem)}
        title="이름 수정"
        initialValue={renameItem?.title ?? ''}
        confirmLabel="저장"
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
        title="새 하위 폴더 추가"
        placeholder="폴더 이름을 입력하세요"
        initialValue="새 폴더"
        confirmLabel="추가"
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
