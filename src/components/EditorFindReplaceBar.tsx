import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CaseSensitive,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Replace,
  ReplaceAll,
  Search,
  X,
} from 'lucide-react';
import {
  EMPTY_SEARCH_HIGHLIGHT,
  findTextMatches,
  SearchHighlightState,
  TextMatchRange,
} from '../lib/editor/searchHighlightExtension';
import { useI18n } from '../lib/i18n';

interface EditorFindReplaceBarProps {
  open: boolean;
  showReplaceByDefault?: boolean;
  seedQuery?: string;
  focusSeq?: number;
  docContent: string;
  onClose: () => void;
  onHighlightChange: (state: SearchHighlightState) => void;
  onJumpToMatch: (match: TextMatchRange) => void;
  onReplaceCurrent: (match: TextMatchRange, replacement: string) => void;
  onReplaceAll: (matches: TextMatchRange[], replacement: string) => void;
}

export const EditorFindReplaceBar: React.FC<EditorFindReplaceBarProps> = ({
  open,
  showReplaceByDefault = false,
  seedQuery = '',
  focusSeq = 0,
  docContent,
  onClose,
  onHighlightChange,
  onJumpToMatch,
  onReplaceCurrent,
  onReplaceAll,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [showReplace, setShowReplace] = useState(showReplaceByDefault);
  const [activeIndex, setActiveIndex] = useState(0);

  const findInputRef = useRef<HTMLInputElement>(null);
  const prevOpenRef = useRef(false);
  const lastFocusSeqRef = useRef(focusSeq);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setShowReplace(showReplaceByDefault);
      if (seedQuery) {
        setQuery(seedQuery);
        setActiveIndex(0);
      }
      const timer = setTimeout(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      }, 20);
      prevOpenRef.current = true;
      lastFocusSeqRef.current = focusSeq;
      return () => clearTimeout(timer);
    }
    if (open && focusSeq !== lastFocusSeqRef.current) {
      lastFocusSeqRef.current = focusSeq;
      if (showReplaceByDefault) {
        setShowReplace(true);
      }
      if (seedQuery) {
        setQuery(seedQuery);
        setActiveIndex(0);
      }
      const timer = setTimeout(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      }, 20);
      return () => clearTimeout(timer);
    }
    if (!open && prevOpenRef.current) {
      prevOpenRef.current = false;
      onHighlightChange(EMPTY_SEARCH_HIGHLIGHT);
    }
  }, [open, showReplaceByDefault, seedQuery, focusSeq, onHighlightChange]);

  useEffect(() => {
    if (open && showReplaceByDefault) {
      setShowReplace(true);
    }
  }, [open, showReplaceByDefault]);

  const matches = useMemo(
    () => (open && query ? findTextMatches(docContent, query, caseSensitive) : []),
    [open, docContent, query, caseSensitive]
  );

  const safeActiveIndex =
    matches.length === 0
      ? 0
      : ((activeIndex % matches.length) + matches.length) % matches.length;

  useEffect(() => {
    if (!open) return;
    onHighlightChange({
      query,
      caseSensitive,
      activeIndex: safeActiveIndex,
    });
  }, [open, query, caseSensitive, safeActiveIndex, onHighlightChange]);

  if (!open) return null;

  const stepMatch = (delta: 1 | -1) => {
    if (matches.length === 0) return;
    const nextIdx =
      (((safeActiveIndex + delta) % matches.length) + matches.length) %
      matches.length;
    setActiveIndex(nextIdx);
    onJumpToMatch(matches[nextIdx]);
  };

  const handleReplaceSingle = () => {
    if (matches.length === 0) return;
    const targetMatch = matches[safeActiveIndex];
    onReplaceCurrent(targetMatch, replaceText);
  };

  const handleReplaceAllClick = () => {
    if (matches.length === 0) return;
    onReplaceAll(matches, replaceText);
    setActiveIndex(0);
  };

  return (
    <div
      data-testid="editor-find-replace-bar"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
      style={{
        backgroundColor:
          'color-mix(in srgb, var(--surface-sheets) 95%, transparent)',
      }}
      className="z-20 border-b border-[var(--divider)] px-3 py-2 backdrop-blur-xl md:px-6"
    >
      {/* Row 1: Find Input + Match Count + Case Toggle + Prev/Next + Close */}
      <div className="mx-auto flex max-w-[39rem] items-center gap-1.5">
        <button
          type="button"
          onClick={() => setShowReplace((prev) => !prev)}
          aria-label={t.editor.findBar.toggleReplaceTitle}
          title={t.editor.findBar.toggleReplaceTitle}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
        >
          <ChevronRight
            strokeWidth={1.6}
            className={`h-3.5 w-3.5 transition-transform duration-150 ${
              showReplace ? 'rotate-90 text-[var(--accent)]' : ''
            }`}
          />
        </button>

        <div className="relative flex min-w-0 flex-1 items-center rounded-md border border-[var(--divider)] bg-[var(--surface-editor)] px-2.5 py-1 focus-within:border-[var(--accent)] focus-within:ring-1 focus-within:ring-[var(--accent)]/35">
          <Search
            className="mr-2 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
            strokeWidth={1.6}
          />
          <input
            ref={findInputRef}
            type="text"
            data-testid="editor-find-input"
            value={query}
            onChange={(e) => {
              const nextQ = e.target.value;
              setQuery(nextQ);
              setActiveIndex(0);
              if (nextQ) {
                const nextMatches = findTextMatches(
                  docContent,
                  nextQ,
                  caseSensitive
                );
                if (nextMatches.length > 0) {
                  onJumpToMatch(nextMatches[0]);
                }
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                stepMatch(e.shiftKey ? -1 : 1);
              }
            }}
            placeholder={t.editor.findBar.findPlaceholder}
            className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
          />
          {query && (
            <span
              data-testid="editor-find-match-count"
              className="ml-2 shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]"
            >
              {matches.length > 0
                ? t.editor.findBar.matchCount(
                    safeActiveIndex + 1,
                    matches.length
                  )
                : t.editor.findBar.noMatches}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setCaseSensitive((prev) => !prev);
            setActiveIndex(0);
          }}
          aria-pressed={caseSensitive}
          title={t.editor.findBar.caseSensitiveTitle}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs transition-colors ${
            caseSensitive
              ? 'bg-[var(--selection-bg)] font-semibold text-[var(--accent)]'
              : 'text-[var(--text-muted)] hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]'
          }`}
        >
          <CaseSensitive className="h-4 w-4" strokeWidth={1.6} />
        </button>

        <button
          type="button"
          disabled={matches.length === 0}
          onClick={() => stepMatch(-1)}
          aria-label={t.editor.findBar.prevMatchTitle}
          title={t.editor.findBar.prevMatchTitle}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-black/[0.05] disabled:opacity-35 dark:hover:bg-white/[0.06]"
        >
          <ChevronUp className="h-4 w-4" strokeWidth={1.6} />
        </button>

        <button
          type="button"
          disabled={matches.length === 0}
          onClick={() => stepMatch(1)}
          aria-label={t.editor.findBar.nextMatchTitle}
          title={t.editor.findBar.nextMatchTitle}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-black/[0.05] disabled:opacity-35 dark:hover:bg-white/[0.06]"
        >
          <ChevronDown className="h-4 w-4" strokeWidth={1.6} />
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label={t.editor.findBar.closeFindTitle}
          title={t.editor.findBar.closeFindTitle}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
        >
          <X className="h-4 w-4" strokeWidth={1.6} />
        </button>
      </div>

      {/* Row 2: Expandable Replace Controls */}
      {showReplace && (
        <div className="mx-auto mt-1.5 flex max-w-[39rem] flex-wrap items-center gap-1.5 pl-8">
          <div className="relative flex min-w-[140px] flex-1 items-center rounded-md border border-[var(--divider)] bg-[var(--surface-editor)] px-2.5 py-1 focus-within:border-[var(--accent)] focus-within:ring-1 focus-within:ring-[var(--accent)]/35">
            <Replace
              className="mr-2 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
              strokeWidth={1.6}
            />
            <input
              type="text"
              data-testid="editor-replace-input"
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleReplaceSingle();
                }
              }}
              placeholder={t.editor.findBar.replacePlaceholder}
              className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
            />
          </div>

          <button
            type="button"
            data-testid="editor-replace-single-btn"
            disabled={matches.length === 0}
            onClick={handleReplaceSingle}
            className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-[var(--divider)] bg-[var(--surface-editor)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-black/[0.04] disabled:opacity-35 dark:hover:bg-white/[0.06]"
          >
            <Replace
              className="h-3.5 w-3.5 text-[var(--accent)]"
              strokeWidth={1.6}
            />
            <span>{t.editor.findBar.replaceButton}</span>
          </button>

          <button
            type="button"
            data-testid="editor-replace-all-btn"
            disabled={matches.length === 0}
            onClick={handleReplaceAllClick}
            className="flex h-7 shrink-0 items-center gap-1 rounded-md bg-[var(--selection-bg)] px-2.5 text-xs font-semibold text-[var(--accent)] transition-opacity hover:opacity-90 disabled:opacity-35"
          >
            <ReplaceAll className="h-3.5 w-3.5" strokeWidth={1.6} />
            <span>{t.editor.findBar.replaceAllButton}</span>
          </button>
        </div>
      )}
    </div>
  );
};
