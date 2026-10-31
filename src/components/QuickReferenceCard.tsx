import React, { useState } from 'react';
import { Columns2, FileText, StickyNote, X } from 'lucide-react';
import { computeSmartPunctuationEdit } from '../lib/editor/smartPunctuation';
import { useI18n } from '../lib/i18n';
import { BinderItem, DocumentData } from '../types/scrivener';

type CardViewMode = 'split' | 'synopsis' | 'notes';

interface QuickReferenceCardProps {
  sheet: BinderItem;
  doc: DocumentData;
  smartPunctuation: boolean;
  onUpdateSynopsis: (synopsis: string) => void;
  onUpdateNotes: (notes: string) => void;
  onClose: () => void;
}

/**
 * Step 4 Section 4: Quick Reference Floating Card (시놉시스 & 노트 플로팅 카드)
 * Translucent backdrop-blur overlay card positioned at the top-right of the Editor
 * allowing writers to view/edit synopsis.txt and notes.rtf without leaving the manuscript.
 */
export const QuickReferenceCard: React.FC<QuickReferenceCardProps> = ({
  sheet,
  doc,
  smartPunctuation,
  onUpdateSynopsis,
  onUpdateNotes,
  onClose,
}) => {
  const { t } = useI18n();
  const [viewMode, setViewMode] = useState<CardViewMode>('split');

  const handleSmartTextareaBeforeInput = (
    e: React.FormEvent<HTMLTextAreaElement>,
    currentValue: string,
    onUpdate: (next: string) => void
  ) => {
    if (!smartPunctuation) return;
    const native = e.nativeEvent as InputEvent;
    if (!native.data || native.isComposing) return;

    const el = e.currentTarget;
    const from = el.selectionStart ?? currentValue.length;
    const to = el.selectionEnd ?? from;
    const edit = computeSmartPunctuationEdit(
      currentValue,
      from,
      to,
      native.data
    );
    if (!edit) return;

    e.preventDefault();
    const nextValue =
      currentValue.slice(0, edit.from) +
      edit.insert +
      currentValue.slice(edit.to);
    onUpdate(nextValue);

    const nextCaret = edit.from + edit.insert.length;
    requestAnimationFrame(() => {
      el.setSelectionRange(nextCaret, nextCaret);
    });
  };

  return (
    <aside
      aria-label={t.quickRef.cardAria}
      style={{
        backgroundColor: 'color-mix(in srgb, var(--surface-sheets) 82%, transparent)',
      }}
      className="absolute right-3 top-14 z-30 flex max-h-[calc(100%-4.5rem)] w-[calc(100%-1.5rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-[var(--divider)] shadow-2xl backdrop-blur-xl sm:right-6"
    >
      {/* Card Header + Mode Tabs */}
      <div className="flex items-center justify-between border-b border-[var(--divider)] px-4 py-2.5">
        <div className="min-w-0 pr-2">
          <h3 className="truncate text-xs font-semibold text-[var(--text-primary)]">
            {sheet.title || t.common.untitledSheet}
          </h3>
          <p className="text-[10px] text-[var(--text-muted)]">
            {t.quickRef.subtitle}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <div className="flex items-center rounded-xl bg-black/[0.04] p-0.5 dark:bg-white/[0.06]">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              title={t.quickRef.splitTitle}
              className={`flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors ${
                viewMode === 'split'
                  ? 'bg-[var(--editor-bg)] text-[var(--accent)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Columns2 className="h-3 w-3 rotate-90" />
              <span>{t.quickRef.splitLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('synopsis')}
              title={t.quickRef.synopsisOnlyTitle}
              className={`flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors ${
                viewMode === 'synopsis'
                  ? 'bg-[var(--editor-bg)] text-[var(--accent)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <FileText className="h-3 w-3" />
              <span>{t.quickRef.synopsisLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('notes')}
              title={t.quickRef.notesOnlyTitle}
              className={`flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors ${
                viewMode === 'notes'
                  ? 'bg-[var(--editor-bg)] text-[var(--accent)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <StickyNote className="h-3 w-3" />
              <span>{t.quickRef.notesLabel}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.quickRef.closeCardAria}
            className="-mr-1.5 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-black/5 hover:text-[var(--text-primary)] dark:hover:bg-white/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Card Body: Split or Tabbed */}
      <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
        {(viewMode === 'split' || viewMode === 'synopsis') && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-[11px] font-semibold tracking-wide text-[var(--text-secondary)]">
                {t.quickRef.synopsisHeader}
              </label>
              <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
                {t.common.formatCharCount(
                  doc.synopsis.replace(/[\r\n]+/g, '').length
                )}
              </span>
            </div>
            <textarea
              rows={viewMode === 'synopsis' ? 8 : 3}
              value={doc.synopsis}
              onBeforeInput={(e) =>
                handleSmartTextareaBeforeInput(e, doc.synopsis, onUpdateSynopsis)
              }
              onChange={(e) => onUpdateSynopsis(e.target.value)}
              placeholder={t.quickRef.synopsisPlaceholder}
              className="select-text w-full resize-none rounded-xl bg-[var(--editor-bg)]/85 p-3 text-xs leading-relaxed text-[var(--editor-text)] outline-none ring-1 ring-[var(--divider)] transition focus:ring-[var(--accent)]"
            />
          </div>
        )}

        {(viewMode === 'split' || viewMode === 'notes') && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-[11px] font-semibold tracking-wide text-[var(--text-secondary)]">
                {t.quickRef.notesHeader}
              </label>
              <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
                {t.common.formatCharCount(
                  doc.notes.replace(/[\r\n]+/g, '').length
                )}
              </span>
            </div>
            <textarea
              rows={viewMode === 'notes' ? 9 : 5}
              value={doc.notes}
              onBeforeInput={(e) =>
                handleSmartTextareaBeforeInput(e, doc.notes, onUpdateNotes)
              }
              onChange={(e) => onUpdateNotes(e.target.value)}
              placeholder={t.quickRef.notesPlaceholder}
              className="select-text w-full resize-none rounded-xl bg-[var(--editor-bg)]/85 p-3 text-xs leading-relaxed text-[var(--editor-text)] outline-none ring-1 ring-[var(--divider)] transition focus:ring-[var(--accent)]"
            />
          </div>
        )}
      </div>
    </aside>
  );
};
