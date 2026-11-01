import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { BinderItem } from '../types/scrivener';

interface ActionMenuProps {
  item: BinderItem | null;
  inTrash: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canDelete: boolean;
  onClose: () => void;
  onRequestRename: (item: BinderItem) => void;
  onMoveUp: (item: BinderItem) => void;
  onMoveDown: (item: BinderItem) => void;
  onDelete: (item: BinderItem) => void;
}

export const ItemActionSheet: React.FC<ActionMenuProps> = ({
  item,
  inTrash,
  canMoveUp,
  canMoveDown,
  canDelete,
  onClose,
  onRequestRename,
  onMoveUp,
  onMoveDown,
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

          <button
            type="button"
            disabled={!canMoveUp}
            onClick={() => {
              onMoveUp(item);
              onClose();
            }}
            className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-black/5 active:bg-black/10 disabled:opacity-35 disabled:hover:bg-transparent dark:hover:bg-white/5"
          >
            <ArrowUp className="h-4 w-4 text-[var(--text-secondary)]" />
            <span>{t.itemAction.moveUp}</span>
          </button>

          <button
            type="button"
            disabled={!canMoveDown}
            onClick={() => {
              onMoveDown(item);
              onClose();
            }}
            className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-black/5 active:bg-black/10 disabled:opacity-35 disabled:hover:bg-transparent dark:hover:bg-white/5"
          >
            <ArrowDown className="h-4 w-4 text-[var(--text-secondary)]" />
            <span>{t.itemAction.moveDown}</span>
          </button>

          {canDelete && (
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
