import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  Columns2,
  Folder,
  FolderInput,
  FolderTree,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { BinderItem } from '../types/scrivener';
import {
  canMoveItemToFolder,
  isSystemRootFolder,
  listValidDestinationFolders,
} from '../utils/treeUtils';

interface ActionMenuProps {
  item: BinderItem | null;
  inTrash: boolean;
  canDelete: boolean;
  canOpenInSplitView?: boolean;
  onClose: () => void;
  onRequestRename: (item: BinderItem) => void;
  onRequestMoveToFolder?: (item: BinderItem) => void;
  onRestoreToDraft?: (item: BinderItem) => void;
  onOpenInSplitView?: (item: BinderItem) => void;
  onDelete: (item: BinderItem) => void;
}

export const ItemActionSheet: React.FC<ActionMenuProps> = ({
  item,
  inTrash,
  canDelete,
  canOpenInSplitView = false,
  onClose,
  onRequestRename,
  onRequestMoveToFolder,
  onRestoreToDraft,
  onOpenInSplitView,
  onDelete,
}) => {
  const { t } = useI18n();

  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [item, onClose]);

  if (!item) return null;

  const isMovable = !isSystemRootFolder(item.type);

  return (
    <div
      style={{
        paddingTop: 'var(--safe-area-top)',
        paddingLeft: 'var(--safe-area-left)',
        paddingRight: 'var(--safe-area-right)',
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 backdrop-blur-[1px] sm:items-center"
      onClick={onClose}
    >
      <div
        style={{
          paddingBottom: 'max(0.75rem, calc(var(--safe-area-bottom) + 0.5rem))',
        }}
        className="w-full max-w-sm rounded-t-2xl bg-[var(--surface-editor)] p-3 shadow-2xl sm:rounded-2xl sm:!pb-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-3 py-2">
          <div className="min-w-0 pr-2">
            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {item.title || t.common.untitled}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {item.type === 'Text'
                ? t.itemAction.textSheet
                : t.itemAction.folder}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="my-1 h-px bg-[var(--divider)]" />

        <div className="flex flex-col gap-0.5">
          {inTrash && isMovable && onRestoreToDraft && (
            <button
              type="button"
              data-testid="action-restore-to-draft"
              onClick={() => {
                const target = item;
                onClose();
                onRestoreToDraft(target);
              }}
              className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-[var(--accent)] transition-colors hover:bg-[var(--selection-bg)] active:opacity-85"
            >
              <RotateCcw className="h-4 w-4" />
              <span>{t.itemAction.restoreToDraft}</span>
            </button>
          )}

          {!inTrash &&
            item.type === 'Text' &&
            canOpenInSplitView &&
            onOpenInSplitView && (
              <button
                type="button"
                data-testid="action-open-in-split-view"
                onClick={() => {
                  const target = item;
                  onClose();
                  onOpenInSplitView(target);
                }}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-black/5 active:bg-black/10 dark:hover:bg-white/5"
              >
                <Columns2 className="h-4 w-4 text-[var(--accent)]" />
                <span>{t.itemAction.openInSplitView}</span>
              </button>
            )}

          <button
            type="button"
            onClick={() => {
              const target = item;
              onClose();
              onRequestRename(target);
            }}
            className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-black/5 active:bg-black/10 dark:hover:bg-white/5"
          >
            <Pencil className="h-4 w-4 text-[var(--text-secondary)]" />
            <span>{t.itemAction.rename}</span>
          </button>

          {isMovable && onRequestMoveToFolder && (
            <button
              type="button"
              data-testid="action-move-to-folder"
              onClick={() => {
                const target = item;
                onClose();
                onRequestMoveToFolder(target);
              }}
              className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-black/5 active:bg-black/10 dark:hover:bg-white/5"
            >
              <FolderInput className="h-4 w-4 text-[var(--text-secondary)]" />
              <span>
                {inTrash
                  ? t.itemAction.restoreToFolder
                  : t.itemAction.moveToFolder}
              </span>
            </button>
          )}

          {canDelete && isMovable && (
            <>
              <div className="my-1 h-px bg-[var(--divider)]" />
              <button
                type="button"
                onClick={() => {
                  onDelete(item);
                  onClose();
                }}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-rose-600 transition-colors hover:bg-rose-500/10 active:bg-rose-500/15 dark:text-rose-400"
              >
                <Trash2 className="h-4 w-4" />
                <span>
                  {inTrash
                    ? t.itemAction.deletePermanent
                    : t.itemAction.moveToTrash}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

interface MoveToFolderDialogProps {
  item: BinderItem | null;
  binder: BinderItem[];
  hasOpenProject: boolean;
  onClose: () => void;
  onSelectDestination: (destinationFolderUuid: string | null) => void;
}

export const MoveToFolderDialog: React.FC<MoveToFolderDialogProps> = ({
  item,
  binder,
  hasOpenProject,
  onClose,
  onSelectDestination,
}) => {
  const { t } = useI18n();

  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [item, onClose]);

  if (!item) return null;

  const destinationEntries = listValidDestinationFolders(binder, item.uuid);
  const canMoveToRoot = canMoveItemToFolder(binder, item.uuid, null);

  const formatFolderTitle = (folder: BinderItem) => {
    if (!hasOpenProject && isSystemRootFolder(folder.type)) {
      return t.library.emptySystemFolderTitle(folder.type, folder.title);
    }
    return folder.title || t.common.untitled;
  };

  const renderFolderIcon = (folder: BinderItem) => {
    if (folder.type === 'DraftFolder') {
      return <BookOpen className="h-4 w-4 shrink-0 text-[var(--accent)]" />;
    }
    if (folder.type === 'ResearchFolder') {
      return (
        <Archive className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
      );
    }
    return <Folder className="h-4 w-4 shrink-0 text-[var(--accent)]/85" />;
  };

  return (
    <div
      data-testid="move-to-folder-dialog"
      style={{
        paddingTop: 'max(1rem, var(--safe-area-top))',
        paddingBottom: 'max(1rem, var(--safe-area-bottom))',
        paddingLeft: 'max(1rem, var(--safe-area-left))',
        paddingRight: 'max(1rem, var(--safe-area-right))',
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[78vh] w-full max-w-sm flex-col rounded-2xl bg-[var(--surface-editor)] p-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2 px-1 pb-2">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              {t.itemAction.moveModalTitle}
            </h3>
            <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
              {t.itemAction.moveModalSubtitle(item.title || t.common.untitled)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="my-1 h-px bg-[var(--divider)]" />

        <div className="flex-1 space-y-1 overflow-y-auto py-1.5">
          {canMoveToRoot && (
            <button
              type="button"
              data-testid="move-dest-root"
              onClick={() => {
                onSelectDestination(null);
                onClose();
              }}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
            >
              <FolderTree className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="truncate">{t.itemAction.moveToBinderRoot}</span>
            </button>
          )}

          {destinationEntries.length === 0 && !canMoveToRoot ? (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
              {t.itemAction.noValidFolders}
            </p>
          ) : (
            destinationEntries.map(({ folder, depth, isCurrentParent }) => (
              <button
                key={folder.uuid}
                type="button"
                disabled={isCurrentParent}
                data-testid={`move-dest-${folder.uuid}`}
                style={{ paddingLeft: `${depth * 16 + 12}px` }}
                onClick={() => {
                  onSelectDestination(folder.uuid);
                  onClose();
                }}
                className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl pr-3 text-left text-sm transition-colors ${
                  isCurrentParent
                    ? 'cursor-not-allowed bg-black/[0.02] text-[var(--text-muted)] opacity-60 dark:bg-white/[0.03]'
                    : 'text-[var(--text-primary)] hover:bg-[var(--selection-bg)] active:opacity-85'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {renderFolderIcon(folder)}
                  <span className="truncate">{formatFolderTitle(folder)}</span>
                </span>
                {isCurrentParent && (
                  <span className="shrink-0 rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)] dark:bg-white/[0.07]">
                    {t.itemAction.currentFolderBadge}
                  </span>
                )}
              </button>
            ))
          )}
        </div>

        <div className="mt-2 flex justify-end border-t border-[var(--divider)] pt-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl px-4 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          >
            {t.common.cancel}
          </button>
        </div>
      </div>
    </div>
  );
};

interface TextPromptDialogProps {
  open: boolean;
  title: string;
  placeholder?: string;
  initialValue: string;
  confirmLabel?: string;
  onClose: () => void;
  onConfirm: (value: string) => void;
}

export const TextPromptDialog: React.FC<TextPromptDialogProps> = ({
  open,
  title,
  placeholder,
  initialValue,
  confirmLabel,
  onClose,
  onConfirm,
}) => {
  const { t } = useI18n();
  const resolvedPlaceholder = placeholder ?? t.itemAction.enterNamePlaceholder;
  const resolvedConfirmLabel = confirmLabel ?? t.common.confirm;

  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setValue(initialValue);
      const timer = setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 40);
      return () => clearTimeout(timer);
    }
  }, [open, initialValue]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onConfirm(trimmed);
    onClose();
  };

  return (
    <div
      style={{
        paddingTop: 'max(1rem, var(--safe-area-top))',
        paddingBottom: 'max(1rem, var(--safe-area-bottom))',
        paddingLeft: 'max(1rem, var(--safe-area-left))',
        paddingRight: 'max(1rem, var(--safe-area-right))',
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-[var(--surface-editor)] p-5 shadow-2xl"
      >
        <h3 className="mb-3 text-base font-semibold text-[var(--text-primary)]">
          {title}
        </h3>
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={resolvedPlaceholder}
          className="w-full rounded-xl bg-black/[0.04] px-3.5 py-3 text-sm text-[var(--text-primary)] outline-none ring-1 ring-transparent transition focus:ring-[var(--accent)] dark:bg-white/[0.06]"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[68px] rounded-xl px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            disabled={!value.trim()}
            className="min-h-[44px] min-w-[68px] rounded-xl bg-[var(--accent)] px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {resolvedConfirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};
