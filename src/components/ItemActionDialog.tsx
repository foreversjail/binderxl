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
  normalizeBinderTitle,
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
  const { locale, t } = useI18n();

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
  const displayTitle =
    normalizeBinderTitle(item.title, item.type, locale) || t.common.untitled;

  return (
    <div
      style={{
        paddingTop: 'var(--safe-area-top)',
        paddingLeft: 'var(--safe-area-left)',
        paddingRight: 'var(--safe-area-right)',
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center"
      onClick={onClose}
    >
      <div
        style={{
          paddingBottom: 'max(0.75rem, calc(var(--safe-area-bottom) + 0.5rem))',
        }}
        className="w-full max-w-sm rounded-t-xl border border-[var(--divider)] bg-[var(--surface-editor)] p-2.5 shadow-2xl sm:rounded-xl sm:!pb-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-2.5 py-2">
          <div className="min-w-0 pr-2">
            <p className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
              {displayTitle}
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              {item.type === 'Text'
                ? t.itemAction.textSheet
                : t.itemAction.folder}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.6} />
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
              className="flex min-h-[42px] w-full items-center gap-3 rounded-md px-3 text-left text-[13.5px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--selection-bg)] active:opacity-85"
            >
              <RotateCcw className="h-4 w-4" strokeWidth={1.6} />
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
                className="flex min-h-[42px] w-full items-center gap-3 rounded-md px-3 text-left text-[13.5px] text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)] active:bg-[var(--binder-active)]"
              >
                <Columns2
                  className="h-4 w-4 text-[var(--accent)]"
                  strokeWidth={1.6}
                />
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
            className="flex min-h-[42px] w-full items-center gap-3 rounded-md px-3 text-left text-[13.5px] text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)] active:bg-[var(--binder-active)]"
          >
            <Pencil
              className="h-4 w-4 text-[var(--text-secondary)]"
              strokeWidth={1.6}
            />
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
              className="flex min-h-[42px] w-full items-center gap-3 rounded-md px-3 text-left text-[13.5px] text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)] active:bg-[var(--binder-active)]"
            >
              <FolderInput
                className="h-4 w-4 text-[var(--text-secondary)]"
                strokeWidth={1.6}
              />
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
                className="flex min-h-[42px] w-full items-center gap-3 rounded-md px-3 text-left text-[13.5px] text-rose-600 transition-colors hover:bg-rose-500/10 active:bg-rose-500/15 dark:text-rose-400"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.6} />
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
  const { locale, t } = useI18n();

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
    return (
      normalizeBinderTitle(folder.title, folder.type, locale) ||
      t.common.untitled
    );
  };

  const renderFolderIcon = (folder: BinderItem) => {
    if (folder.type === 'DraftFolder') {
      return (
        <BookOpen
          className="h-4 w-4 shrink-0 text-[var(--accent)]"
          strokeWidth={1.6}
        />
      );
    }
    if (folder.type === 'ResearchFolder') {
      return (
        <Archive
          className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
          strokeWidth={1.6}
        />
      );
    }
    return (
      <Folder
        className="h-4 w-4 shrink-0 text-[var(--accent)]/85"
        strokeWidth={1.6}
      />
    );
  };

  const targetDisplayTitle =
    normalizeBinderTitle(item.title, item.type, locale) || t.common.untitled;

  return (
    <div
      data-testid="move-to-folder-dialog"
      style={{
        paddingTop: 'max(1rem, var(--safe-area-top))',
        paddingBottom: 'max(1rem, var(--safe-area-bottom))',
        paddingLeft: 'max(1rem, var(--safe-area-left))',
        paddingRight: 'max(1rem, var(--safe-area-right))',
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[78vh] w-full max-w-sm flex-col rounded-xl border border-[var(--divider)] bg-[var(--surface-editor)] p-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2 px-1 pb-2.5">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              {t.itemAction.moveModalTitle}
            </h3>
            <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
              {t.itemAction.moveModalSubtitle(targetDisplayTitle)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>

        <div className="my-1 h-px bg-[var(--divider)]" />

        <div className="flex-1 space-y-0.5 overflow-y-auto py-1.5">
          {canMoveToRoot && (
            <button
              type="button"
              data-testid="move-dest-root"
              onClick={() => {
                onSelectDestination(null);
                onClose();
              }}
              className="flex min-h-[40px] w-full items-center gap-2.5 rounded-md px-3 py-1.5 text-left text-[13.5px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)]"
            >
              <FolderTree
                className="h-4 w-4 shrink-0 text-[var(--accent)]"
                strokeWidth={1.6}
              />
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
                className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-md pr-3 text-left text-[13.5px] transition-colors ${
                  isCurrentParent
                    ? 'cursor-not-allowed bg-[var(--surface-muted)] text-[var(--text-muted)] opacity-70'
                    : 'text-[var(--text-primary)] hover:bg-[var(--selection-bg)] active:opacity-85'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {renderFolderIcon(folder)}
                  <span className="truncate">{formatFolderTitle(folder)}</span>
                </span>
                {isCurrentParent && (
                  <span className="shrink-0 rounded border border-[var(--divider)] bg-[var(--surface-editor)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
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
            className="min-h-[36px] rounded-md border border-[var(--divider)] bg-[var(--surface-muted)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl border border-[var(--divider)] bg-[var(--surface-editor)] p-5 shadow-2xl"
      >
        <h3 className="mb-3 text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
          {title}
        </h3>
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={resolvedPlaceholder}
          className="w-full rounded-md border border-[var(--divider)] bg-[var(--surface-sheets)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none transition focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]/35"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[64px] rounded-md border border-[var(--divider)] bg-[var(--surface-muted)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            disabled={!value.trim()}
            className="min-h-[36px] min-w-[64px] rounded-md bg-[var(--accent)] px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {resolvedConfirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};
