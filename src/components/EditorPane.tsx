import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  AlertTriangle,
  AlignVerticalJustifyCenter,
  Check,
  ChevronRight,
  Cloud,
  CloudOff,
  Columns2,
  Eye,
  FilePlus2,
  FolderSearch,
  Maximize2,
  Minimize2,
  PanelLeft,
  Pin,
  Quote,
  RefreshCw,
  Rows2,
  Search,
  Settings,
  SlidersHorizontal,
  Smartphone,
  X,
} from 'lucide-react';
import {
  EMPTY_SEARCH_HIGHLIGHT,
  SearchHighlightState,
  TextMatchRange,
} from '../lib/editor/searchHighlightExtension';
import { computeSmartPunctuationEdit } from '../lib/editor/smartPunctuation';
import { useI18n } from '../lib/i18n';
import { useScrivStore } from '../store/useScrivStore';
import { useThemeStudioStore } from '../store/useThemeStudioStore';
import {
  AppLocale,
  BinderItem,
  CounterMode,
  DocumentData,
  InlineFormatSpan,
  SplitPaneSlot,
} from '../types/scrivener';
import {
  collectAllTextSheetsWithFolders,
  findItemByUuid,
  findParentOfItem,
  formatCounter,
  isInsideTrash,
  isSystemRootFolder,
  normalizeBinderTitle,
} from '../utils/treeUtils';
import { EditorFindReplaceBar } from './EditorFindReplaceBar';
import {
  PlainTextProseEditor,
  PlainTextProseEditorHandle,
} from './PlainTextProseEditor';
import { QuickReferenceCard } from './QuickReferenceCard';

function useIsTabletOrDesktop(breakpoint = 768): boolean {
  const [matches, setMatches] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= breakpoint : true
  );

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mq = window.matchMedia(`(min-width: ${breakpoint}px)`);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [breakpoint]);

  return matches;
}

interface SlotFindBarState {
  open: boolean;
  showReplace: boolean;
  seedQuery: string;
  focusSeq: number;
}

const INITIAL_SLOT_FIND_STATE: SlotFindBarState = {
  open: false,
  showReplace: false,
  seedQuery: '',
  focusSeq: 0,
};

interface SingleEditorCanvasProps {
  slot: SplitPaneSlot;
  sheet: BinderItem | null;
  doc: DocumentData | undefined;
  isSplitMode: boolean;
  isActiveSlot: boolean;
  selectableSheets: Array<{ uuid: string; label: string }>;
  isSlotInspectorOpen: boolean;
  onToggleSlotInspector: () => void;
  onCloseSlotInspector: () => void;
  findState: SlotFindBarState;
  onToggleFind: () => void;
  onCloseFind: () => void;
  onActivateSlot: () => void;
  onSelectSlotSheet: (uuid: string) => void;
  onCloseSplitPane?: () => void;
  onRegisterHandle: (
    slot: SplitPaneSlot,
    handle: PlainTextProseEditorHandle | null
  ) => void;
  hasOpenProject: boolean;
  binder: BinderItem[];
  selectedFolderId: string;
  smartPunctuation: boolean;
  typewriterMode: boolean;
  paragraphFocus: boolean;
  isDistractionFree: boolean;
  isQuickMenuOpen: boolean;
  layoutMeasureKey: string;
  counterMode: CounterMode;
  locale: AppLocale;
  onDismissQuickMenu: () => void;
  setDistractionFree: (active: boolean) => void;
  renameBinderItem: (uuid: string, title: string, allowRaw?: boolean) => void;
  updateSheetContent: (
    uuid: string,
    content: string,
    contentFormats?: InlineFormatSpan[]
  ) => void;
  updateSheetSynopsis: (uuid: string, synopsis: string) => void;
  updateSheetNotes: (uuid: string, notes: string) => void;
  addTextSheet: (parentFolderUuid: string, title?: string) => string | null;
  setProjectExplorerOpen: (open: boolean) => void;
  cycleCounterMode: () => void;
}

const SingleEditorCanvas: React.FC<SingleEditorCanvasProps> = ({
  slot,
  sheet,
  doc,
  isSplitMode,
  isActiveSlot,
  selectableSheets,
  isSlotInspectorOpen,
  onToggleSlotInspector,
  onCloseSlotInspector,
  findState,
  onToggleFind,
  onCloseFind,
  onActivateSlot,
  onSelectSlotSheet,
  onCloseSplitPane,
  onRegisterHandle,
  hasOpenProject,
  binder,
  selectedFolderId,
  smartPunctuation,
  typewriterMode,
  paragraphFocus,
  isDistractionFree,
  isQuickMenuOpen,
  layoutMeasureKey,
  counterMode,
  locale,
  onDismissQuickMenu,
  setDistractionFree,
  renameBinderItem,
  updateSheetContent,
  updateSheetSynopsis,
  updateSheetNotes,
  addTextSheet,
  setProjectExplorerOpen,
  cycleCounterMode,
}) => {
  const { t } = useI18n();
  const [isProseFocused, setIsProseFocused] = useState(false);
  const [searchHighlight, setSearchHighlight] = useState<SearchHighlightState>(
    EMPTY_SEARCH_HIGHLIGHT
  );

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const proseEditorRef = useRef<PlainTextProseEditorHandle | null>(null);
  const lastScrollTopRef = useRef(0);
  const programmaticScrollUntilRef = useRef(0);
  const typewriterRafRef = useRef<number | null>(null);

  const bindEditorRef = useCallback(
    (handle: PlainTextProseEditorHandle | null) => {
      proseEditorRef.current = handle;
      onRegisterHandle(slot, handle);
    },
    [onRegisterHandle, slot]
  );

  const centerPosInVisibleViewport = useCallback(
    (
      view: EditorView | null,
      pos: number,
      behavior: ScrollBehavior = 'smooth'
    ) => {
      const container = scrollContainerRef.current;
      if (!container || !view || !view.dom.isConnected) return;

      const safePos = Math.max(0, Math.min(pos, view.state.doc.length));
      let coords: ReturnType<EditorView['coordsAtPos']> = null;
      try {
        coords = view.coordsAtPos(safePos);
      } catch {
        return;
      }
      if (!coords) return;

      const containerRect = container.getBoundingClientRect();
      const vv = typeof window !== 'undefined' ? window.visualViewport : null;
      const vvTop = vv ? vv.offsetTop : 0;
      const vvBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;

      const visibleTop = Math.max(containerRect.top, vvTop);
      const visibleBottom = Math.min(containerRect.bottom, vvBottom);
      if (visibleBottom <= visibleTop) return;

      const targetCenterY = (visibleTop + visibleBottom) / 2;
      const caretCenterY = (coords.top + coords.bottom) / 2;
      const deltaY = caretCenterY - targetCenterY;

      if (Math.abs(deltaY) < 2) return;

      programmaticScrollUntilRef.current = Date.now() + 450;
      const nextScrollTop = Math.max(0, container.scrollTop + deltaY);
      container.scrollTo({
        top: nextScrollTop,
        behavior,
      });
    },
    []
  );

  const scheduleTypewriterScroll = useCallback(
    (view: EditorView | null, behavior: ScrollBehavior = 'smooth') => {
      if (typewriterRafRef.current !== null) {
        cancelAnimationFrame(typewriterRafRef.current);
      }
      typewriterRafRef.current = requestAnimationFrame(() => {
        typewriterRafRef.current = null;
        if (!view) return;
        centerPosInVisibleViewport(
          view,
          view.state.selection.main.head,
          behavior
        );
      });
    },
    [centerPosInVisibleViewport]
  );

  useEffect(() => {
    return () => {
      if (typewriterRafRef.current !== null) {
        cancelAnimationFrame(typewriterRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
      lastScrollTopRef.current = 0;
    }
  }, [sheet?.uuid]);

  useEffect(() => {
    if (!typewriterMode) return;

    const view = proseEditorRef.current?.getView() ?? null;
    if (view && view.hasFocus) {
      scheduleTypewriterScroll(view, 'smooth');
    }

    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const handleViewportResize = () => {
      const currentView = proseEditorRef.current?.getView() ?? null;
      if (currentView && currentView.hasFocus) {
        scheduleTypewriterScroll(currentView, 'smooth');
      }
    };

    if (vv) {
      vv.addEventListener('resize', handleViewportResize);
    }
    window.addEventListener('resize', handleViewportResize);

    return () => {
      if (vv) {
        vv.removeEventListener('resize', handleViewportResize);
      }
      window.removeEventListener('resize', handleViewportResize);
    };
  }, [typewriterMode, scheduleTypewriterScroll]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const currentTop = e.currentTarget.scrollTop;
    if (Date.now() < programmaticScrollUntilRef.current) {
      lastScrollTopRef.current = currentTop;
      return;
    }
    if (isDistractionFree && currentTop < lastScrollTopRef.current - 6) {
      setDistractionFree(false);
    }
    lastScrollTopRef.current = currentTop;
  };

  const handleTitleBeforeInput = (e: React.FormEvent<HTMLInputElement>) => {
    if (!smartPunctuation || !sheet) return;
    const native = e.nativeEvent as InputEvent;
    if (!native.data || native.isComposing) return;

    const el = e.currentTarget;
    const currentVal = sheet.title;
    const from = el.selectionStart ?? currentVal.length;
    const to = el.selectionEnd ?? from;
    const edit = computeSmartPunctuationEdit(currentVal, from, to, native.data);
    if (!edit) return;

    e.preventDefault();
    const nextTitle =
      currentVal.slice(0, edit.from) + edit.insert + currentVal.slice(edit.to);
    setDistractionFree(true);
    renameBinderItem(sheet.uuid, nextTitle, true);

    const nextCaret = edit.from + edit.insert.length;
    requestAnimationFrame(() => {
      el.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const handleJumpToMatch = useCallback(
    (match: TextMatchRange) => {
      const view = proseEditorRef.current?.getView() ?? null;
      if (!view) return;
      const docLen = view.state.doc.length;
      const safeFrom = Math.max(0, Math.min(match.from, docLen));
      const safeTo = Math.max(safeFrom, Math.min(match.to, docLen));
      view.dispatch({
        selection: EditorSelection.range(safeFrom, safeTo),
      });
      requestAnimationFrame(() => {
        centerPosInVisibleViewport(view, safeFrom, 'smooth');
      });
    },
    [centerPosInVisibleViewport]
  );

  const handleReplaceCurrent = useCallback(
    (match: TextMatchRange, replacement: string) => {
      proseEditorRef.current?.replaceRange(match.from, match.to, replacement);
    },
    []
  );

  const handleReplaceAll = useCallback(
    (matches: TextMatchRange[], replacement: string) => {
      proseEditorRef.current?.replaceAllRanges(matches, replacement);
    },
    []
  );

  const hasNotesOrSynopsis = Boolean(
    doc?.synopsis.trim() || doc?.notes.trim()
  );

  const selectOptions = useMemo(() => {
    if (!sheet) return selectableSheets;
    if (selectableSheets.some((o) => o.uuid === sheet.uuid)) {
      return selectableSheets;
    }
    return [
      { uuid: sheet.uuid, label: sheet.title || t.common.untitled },
      ...selectableSheets,
    ];
  }, [selectableSheets, sheet, t.common.untitled]);

  return (
    <section
      data-testid={`editor-canvas-${slot}`}
      data-active-slot={isSplitMode ? String(isActiveSlot) : undefined}
      onMouseDownCapture={() => {
        if (isSplitMode && !isActiveSlot) {
          onActivateSlot();
        }
      }}
      onFocusCapture={() => {
        if (isSplitMode && !isActiveSlot) {
          onActivateSlot();
        }
      }}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
    >
      {/* Compact Split Pane Sub-Header (Tablet / Desktop Split View only) */}
      {isSplitMode && (
        <div
          data-testid={`split-pane-header-${slot}`}
          className={`z-10 flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--divider)] bg-[var(--surface-sheets)] px-3 transition-opacity duration-300 ${
            isDistractionFree
              ? 'pointer-events-none opacity-0'
              : 'opacity-100'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full transition-colors ${
                isActiveSlot
                  ? 'bg-[var(--accent)]'
                  : 'bg-[var(--text-muted)]/35'
              }`}
            />
            <select
              data-testid={`split-sheet-select-${slot}`}
              aria-label={t.editor.splitSelectSheetAria}
              value={sheet?.uuid ?? ''}
              onChange={(e) => {
                if (e.target.value) {
                  onSelectSlotSheet(e.target.value);
                }
              }}
              className="min-w-0 max-w-full flex-1 truncate rounded bg-transparent py-1 text-xs font-medium text-[var(--text-primary)] outline-none hover:bg-[var(--binder-hover)] focus:ring-1 focus:ring-[var(--accent)]"
            >
              {!sheet && <option value="">{t.editor.noSheetSelectedTitle}</option>}
              {selectOptions.map((opt) => (
                <option
                  key={opt.uuid}
                  value={opt.uuid}
                  className="bg-[var(--surface-sheets)] text-[var(--text-primary)]"
                >
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            {sheet && doc && (
              <button
                type="button"
                onClick={cycleCounterMode}
                title={t.editor.counterBadgeTitle}
                className="mr-1 rounded px-1.5 py-0.5 text-[10.5px] tabular-nums text-[var(--text-muted)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
              >
                {formatCounter(doc.content, counterMode, locale)}
              </button>
            )}

            <button
              type="button"
              disabled={!sheet}
              onClick={onToggleFind}
              aria-label={t.editor.findReplaceAria}
              title={t.editor.findReplaceTitle}
              className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors disabled:opacity-35 ${
                findState.open
                  ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Search className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>

            <button
              type="button"
              disabled={!sheet}
              onClick={onToggleSlotInspector}
              aria-label={t.editor.synopsisNotesAria}
              title={t.editor.synopsisNotesTitle}
              className={`relative flex h-7 w-7 items-center justify-center rounded-md transition-colors disabled:opacity-35 ${
                isSlotInspectorOpen
                  ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Pin className="h-3.5 w-3.5" strokeWidth={1.6} />
              {hasNotesOrSynopsis && !isSlotInspectorOpen && (
                <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
              )}
            </button>

            {onCloseSplitPane && (
              <button
                type="button"
                data-testid="close-split-pane-btn"
                onClick={onCloseSplitPane}
                aria-label={t.editor.closeSplitPaneAria}
                title={t.editor.closeSplitPaneAria}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* In-Document Find & Replace Bar */}
      {sheet && doc && (
        <EditorFindReplaceBar
          open={findState.open}
          showReplaceByDefault={findState.showReplace}
          seedQuery={findState.seedQuery}
          focusSeq={findState.focusSeq}
          docContent={doc.content}
          onClose={() => {
            onCloseFind();
            proseEditorRef.current?.focus();
          }}
          onHighlightChange={setSearchHighlight}
          onJumpToMatch={handleJumpToMatch}
          onReplaceCurrent={handleReplaceCurrent}
          onReplaceAll={handleReplaceAll}
        />
      )}

      {/* Backdrop-blur Quick Reference Floating Card */}
      {isSlotInspectorOpen && sheet && doc && (
        <QuickReferenceCard
          sheet={sheet}
          doc={doc}
          smartPunctuation={smartPunctuation}
          onUpdateSynopsis={(synopsis) =>
            updateSheetSynopsis(sheet.uuid, synopsis)
          }
          onUpdateNotes={(notes) => updateSheetNotes(sheet.uuid, notes)}
          onClose={onCloseSlotInspector}
        />
      )}

      {/* Center Plain Text Manuscript Writing Canvas */}
      {sheet && doc ? (
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          onClick={(e) => {
            if (isQuickMenuOpen) {
              onDismissQuickMenu();
            }
            if (e.target === e.currentTarget) {
              proseEditorRef.current?.focus();
            }
          }}
          style={{
            paddingLeft: isSplitMode
              ? 'min(var(--editor-padding-x), 10%)'
              : 'min(var(--editor-padding-x), 20%)',
            paddingRight: isSplitMode
              ? 'min(var(--editor-padding-x), 10%)'
              : 'min(var(--editor-padding-x), 20%)',
            paddingTop: typewriterMode
              ? 'calc(var(--app-height, 100vh) * 0.5)'
              : isSplitMode
                ? '2rem'
                : '3.25rem',
            paddingBottom: typewriterMode
              ? 'calc(var(--app-height, 100vh) * 0.5)'
              : '8rem',
          }}
          className="flex-1 overflow-y-auto"
        >
          <article
            style={{ fontFamily: 'var(--editor-font-family)' }}
            className="mx-auto w-full max-w-[39rem]"
          >
            {/* Editorial Sheet Title */}
            <input
              type="text"
              value={sheet.title}
              onBeforeInput={handleTitleBeforeInput}
              onChange={(e) => {
                setDistractionFree(true);
                renameBinderItem(sheet.uuid, e.target.value, true);
              }}
              onFocus={() => setIsProseFocused(false)}
              onBlur={(e) => {
                const trimmed = e.target.value.trim();
                renameBinderItem(
                  sheet.uuid,
                  trimmed || t.common.untitledSheet,
                  true
                );
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  proseEditorRef.current?.focus();
                }
              }}
              placeholder={t.common.untitled}
              style={{
                color: 'var(--editor-text)',
                caretColor: 'var(--editor-accent)',
              }}
              className={`select-text w-full bg-transparent text-[26px] font-medium leading-[1.2] tracking-[-0.015em] transition-opacity duration-200 placeholder:text-[var(--text-muted)]/45 focus:outline-none sm:text-[32px] ${
                paragraphFocus && isProseFocused ? 'opacity-30' : 'opacity-100'
              }`}
            />

            {/* Signature Mint Editorial Divider Rule */}
            <div
              aria-hidden="true"
              className={`mb-9 mt-5 h-px w-16 bg-[var(--accent)]/45 transition-opacity duration-200 ${
                paragraphFocus && isProseFocused ? 'opacity-30' : 'opacity-100'
              }`}
            />

            {/* Block-level Plain Text Prose Editor */}
            <PlainTextProseEditor
              key={`${slot}:${sheet.uuid}`}
              ref={bindEditorRef}
              value={doc.content}
              formats={doc.contentFormats}
              placeholder={t.editor.prosePlaceholder}
              smartPunctuation={smartPunctuation}
              paragraphFocus={paragraphFocus}
              searchHighlight={searchHighlight}
              onUserTyping={() => {
                if (isQuickMenuOpen) onDismissQuickMenu();
                setDistractionFree(true);
              }}
              onCaretActivity={(view) => {
                if (typewriterMode) {
                  scheduleTypewriterScroll(view, 'smooth');
                }
              }}
              onFocusChange={(focused) => setIsProseFocused(focused)}
              onChange={(nextText, nextFormats) =>
                updateSheetContent(sheet.uuid, nextText, nextFormats)
              }
              layoutMeasureKey={layoutMeasureKey}
            />
          </article>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <p className="text-base font-semibold text-[var(--text-secondary)]">
            {hasOpenProject
              ? t.editor.noSheetSelectedTitle
              : t.editor.noProjectOpenTitle}
          </p>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[var(--text-muted)]">
            {hasOpenProject
              ? t.editor.noSheetSelectedDesc
              : t.editor.noProjectOpenDesc}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {!hasOpenProject && (
              <button
                type="button"
                onClick={() => setProjectExplorerOpen(true)}
                className="flex min-h-[38px] items-center gap-2 rounded-md bg-[var(--accent)] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90"
              >
                <FolderSearch className="h-4 w-4" strokeWidth={1.6} />
                <span>{t.editor.openScrivProjectButton}</span>
              </button>
            )}
            {!isInsideTrash(binder, selectedFolderId) && (
              <button
                type="button"
                onClick={() =>
                  addTextSheet(selectedFolderId, t.common.untitledSheet)
                }
                className={`flex min-h-[38px] items-center gap-2 rounded-md px-4 text-xs font-semibold transition-opacity hover:opacity-90 ${
                  hasOpenProject
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--selection-bg)] text-[var(--accent)]'
                }`}
              >
                <FilePlus2 className="h-4 w-4" strokeWidth={1.6} />
                <span>{t.editor.createNewTextSheetButton}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

export const EditorPane: React.FC = () => {
  const { locale, t } = useI18n();
  const binder = useScrivStore((s) => s.binder);
  const documents = useScrivStore((s) => s.documents);
  const selectedFolderId = useScrivStore((s) => s.selectedFolderId);
  const selectedSheetId = useScrivStore((s) => s.selectedSheetId);
  const desktopLayout = useScrivStore((s) => s.desktopLayout);
  const isSplitView = useScrivStore((s) => s.isSplitView);
  const splitDirection = useScrivStore((s) => s.splitDirection);
  const secondarySheetId = useScrivStore((s) => s.secondarySheetId);
  const activeSplitPane = useScrivStore((s) => s.activeSplitPane);
  const projectSearchQuery = useScrivStore((s) => s.projectSearchQuery);

  const toggleSplitView = useScrivStore((s) => s.toggleSplitView);
  const setSplitView = useScrivStore((s) => s.setSplitView);
  const setSplitDirection = useScrivStore((s) => s.setSplitDirection);
  const setActiveSplitPane = useScrivStore((s) => s.setActiveSplitPane);
  const selectSheet = useScrivStore((s) => s.selectSheet);

  const storageKind = useScrivStore((s) => s.storageKind);
  const localProjectRoot = useScrivStore((s) => s.localProjectRoot);
  const driveMapping = useScrivStore((s) => s.driveMapping);
  const dropboxMapping = useScrivStore((s) => s.dropboxMapping);
  const driveStatus = useScrivStore((s) => s.driveStatus);
  const dropboxStatus = useScrivStore((s) => s.dropboxStatus);
  const settings = useScrivStore((s) => s.settings);
  const syncNow = useScrivStore((s) => s.syncNow);

  const activeConfig = useThemeStudioStore((s) => s.activeConfig);
  const smartPunctuation = useThemeStudioStore((s) => s.smartPunctuation);
  const typewriterMode = useThemeStudioStore((s) => s.typewriterMode);
  const paragraphFocus = useThemeStudioStore((s) => s.paragraphFocus);
  const toggleSmartPunctuation = useThemeStudioStore(
    (s) => s.toggleSmartPunctuation
  );
  const toggleTypewriterMode = useThemeStudioStore(
    (s) => s.toggleTypewriterMode
  );
  const toggleParagraphFocus = useThemeStudioStore(
    (s) => s.toggleParagraphFocus
  );

  const isDistractionFree = useScrivStore((s) => s.isDistractionFree);
  const setDistractionFree = useScrivStore((s) => s.setDistractionFree);
  const isInspectorOpen = useScrivStore((s) => s.isInspectorOpen);
  const toggleInspector = useScrivStore((s) => s.toggleInspector);
  const setInspectorOpen = useScrivStore((s) => s.setInspectorOpen);
  const setSettingsOpen = useScrivStore((s) => s.setSettingsOpen);
  const setProjectExplorerOpen = useScrivStore((s) => s.setProjectExplorerOpen);

  const setMobilePane = useScrivStore((s) => s.setMobilePane);
  const setDesktopLayout = useScrivStore((s) => s.setDesktopLayout);
  const toggleSidebarFromEditor = useScrivStore(
    (s) => s.toggleSidebarFromEditor
  );
  const renameBinderItem = useScrivStore((s) => s.renameBinderItem);
  const updateSheetContent = useScrivStore((s) => s.updateSheetContent);
  const updateSheetSynopsis = useScrivStore((s) => s.updateSheetSynopsis);
  const updateSheetNotes = useScrivStore((s) => s.updateSheetNotes);
  const addTextSheet = useScrivStore((s) => s.addTextSheet);
  const updateSettings = useScrivStore((s) => s.updateSettings);
  const cycleCounterMode = useScrivStore((s) => s.cycleCounterMode);

  const isTabletOrDesktop = useIsTabletOrDesktop(768);
  const effectiveSplitView = isTabletOrDesktop && isSplitView;
  const isFocusLayout = desktopLayout === 'editor-only';

  const [showSyncToast, setShowSyncToast] = useState(false);
  const [isQuickMenuOpen, setIsQuickMenuOpen] = useState(false);
  const [isSecondaryInspectorOpen, setIsSecondaryInspectorOpen] =
    useState(false);
  const [findStates, setFindStates] = useState<
    Record<SplitPaneSlot, SlotFindBarState>
  >({
    primary: INITIAL_SLOT_FIND_STATE,
    secondary: INITIAL_SLOT_FIND_STATE,
  });

  const editorHandlesRef = useRef<
    Record<SplitPaneSlot, PlainTextProseEditorHandle | null>
  >({
    primary: null,
    secondary: null,
  });

  const registerHandle = useCallback(
    (slot: SplitPaneSlot, handle: PlainTextProseEditorHandle | null) => {
      editorHandlesRef.current[slot] = handle;
    },
    []
  );

  const primarySheet = findItemByUuid(binder, selectedSheetId);
  const primaryDoc = selectedSheetId ? documents[selectedSheetId] : undefined;

  const resolvedSecondaryUuid = secondarySheetId ?? selectedSheetId;
  const secondarySheet = effectiveSplitView
    ? findItemByUuid(binder, resolvedSecondaryUuid)
    : null;
  const secondaryDoc =
    effectiveSplitView && resolvedSecondaryUuid
      ? documents[resolvedSecondaryUuid]
      : undefined;

  const activeSlot: SplitPaneSlot = effectiveSplitView
    ? activeSplitPane
    : 'primary';
  const focusedSlotSheet =
    activeSlot === 'secondary' ? secondarySheet : primarySheet;
  const focusedSlotDoc = activeSlot === 'secondary' ? secondaryDoc : primaryDoc;

  const hasOpenProject = Boolean(
    driveMapping ||
      dropboxMapping ||
      (storageKind === 'local' && localProjectRoot)
  );

  const formatFolderLabel = useCallback(
    (folder: BinderItem | null): string => {
      if (!folder) return '';
      if (!hasOpenProject && isSystemRootFolder(folder.type)) {
        return t.library.emptySystemFolderTitle(folder.type, folder.title);
      }
      return (
        normalizeBinderTitle(folder.title, folder.type, locale) ||
        t.common.untitled
      );
    },
    [hasOpenProject, locale, t.common.untitled, t.library]
  );

  const breadcrumbFolderName = useMemo(() => {
    if (focusedSlotSheet) {
      const parent = findParentOfItem(binder, focusedSlotSheet.uuid);
      if (parent) return formatFolderLabel(parent);
    }
    const fallbackFolder = findItemByUuid(binder, selectedFolderId);
    return formatFolderLabel(fallbackFolder);
  }, [binder, focusedSlotSheet, formatFolderLabel, selectedFolderId]);

  const selectableSheets = useMemo(() => {
    const entries = collectAllTextSheetsWithFolders(binder).filter(
      (entry) => !entry.inTrash
    );
    return entries.map((entry) => {
      const folderNames = entry.folderTrail.map((f) => {
        if (!hasOpenProject && isSystemRootFolder(f.type)) {
          return t.library.emptySystemFolderTitle(
            f.type,
            f.title || t.common.untitled
          );
        }
        return (
          normalizeBinderTitle(f.title, f.type, locale) || t.common.untitled
        );
      });
      const sheetTitle = entry.sheet.title || t.common.untitled;
      return {
        uuid: entry.sheet.uuid,
        label:
          folderNames.length > 0
            ? `${folderNames.join(' › ')} / ${sheetTitle}`
            : sheetTitle,
      };
    });
  }, [binder, hasOpenProject, locale, t.common.untitled, t.library]);

  const openFindForSlot = useCallback(
    (slot: SplitPaneSlot, showReplace: boolean) => {
      const view = editorHandlesRef.current[slot]?.getView() ?? null;
      let selectedSeed = '';
      if (view) {
        const sel = view.state.selection.main;
        if (!sel.empty && sel.to - sel.from <= 120) {
          const rawSel = view.state.sliceDoc(sel.from, sel.to);
          if (!rawSel.includes('\n')) {
            selectedSeed = rawSel;
          }
        }
      }
      const fallbackSeed = selectedSeed || projectSearchQuery.trim();
      setDistractionFree(false);
      setIsQuickMenuOpen(false);
      setFindStates((prev) => ({
        ...prev,
        [slot]: {
          open: true,
          showReplace,
          seedQuery: fallbackSeed || prev[slot].seedQuery,
          focusSeq: prev[slot].focusSeq + 1,
        },
      }));
    },
    [projectSearchQuery, setDistractionFree]
  );

  const toggleFindForSlot = useCallback(
    (slot: SplitPaneSlot) => {
      setFindStates((prev) => {
        if (prev[slot].open) {
          return {
            ...prev,
            [slot]: { ...prev[slot], open: false },
          };
        }
        return prev;
      });
      if (!findStates[slot].open) {
        openFindForSlot(slot, false);
      }
    },
    [findStates, openFindForSlot]
  );

  const closeFindForSlot = useCallback((slot: SplitPaneSlot) => {
    setFindStates((prev) => ({
      ...prev,
      [slot]: { ...prev[slot], open: false },
    }));
  }, []);

  const counterModeOptions: { id: CounterMode; label: string }[] = [
    { id: 'chars', label: t.editor.counterOptions.chars },
    { id: 'charsNoSpace', label: t.editor.counterOptions.charsNoSpace },
    { id: 'words', label: t.editor.counterOptions.words },
  ];

  const layoutMeasureKey = `${activeConfig.fontId}|${activeConfig.fontSize}|${activeConfig.lineHeight}|${activeConfig.paragraphSpacing}|${activeConfig.textIndent}|${activeConfig.editorPaddingX}`;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();

      if (key === 's' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        void syncNow();
        setShowSyncToast(true);
        setTimeout(() => setShowSyncToast(false), 2600);
        return;
      }

      if (key === 'f' && !e.shiftKey && !e.altKey) {
        if (!focusedSlotSheet) return;
        e.preventDefault();
        openFindForSlot(activeSlot, false);
        return;
      }

      if (key === 'h' && !e.shiftKey && !e.altKey) {
        if (!focusedSlotSheet) return;
        e.preventDefault();
        openFindForSlot(activeSlot, true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeSlot, focusedSlotSheet, openFindForSlot, syncNow]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (isDistractionFree && e.deltaY < -4) {
      setDistractionFree(false);
    }
  };

  const handleScreenTouchOrPointer = () => {
    if (isDistractionFree) {
      setDistractionFree(false);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isDistractionFree && e.clientY < 56) {
      setDistractionFree(false);
    }
  };

  const handleSidebarButtonClick = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setMobilePane('sheets');
    } else {
      if (isDistractionFree) {
        setDistractionFree(false);
      }
      toggleSidebarFromEditor();
    }
  };

  const hasNotesOrSynopsis = Boolean(
    focusedSlotDoc?.synopsis.trim() || focusedSlotDoc?.notes.trim()
  );
  const isFocusedSlotInspectorOpen =
    activeSlot === 'secondary' ? isSecondaryInspectorOpen : isInspectorOpen;

  const hasActiveFocusFeature = typewriterMode || paragraphFocus;

  const renderSyncIcon = () => {
    if (storageKind === 'local') {
      if (driveStatus.syncState === 'syncing') {
        return (
          <RefreshCw
            className="h-4 w-4 animate-spin text-[var(--accent)]"
            strokeWidth={1.6}
          />
        );
      }
      if (driveStatus.syncState === 'pending' || driveStatus.dirtyCount > 0) {
        return (
          <span className="relative inline-flex items-center justify-center">
            <Smartphone
              className="h-4 w-4 text-[var(--text-secondary)]"
              strokeWidth={1.6}
            />
            <span className="absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-amber-500" />
          </span>
        );
      }
      return (
        <span className="relative inline-flex items-center justify-center">
          <Smartphone
            className="h-4 w-4 text-[var(--text-secondary)]"
            strokeWidth={1.6}
          />
          <Check
            className="absolute -bottom-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-[var(--editor-bg)] text-[var(--accent)]"
            strokeWidth={2}
          />
        </span>
      );
    }

    const activeCloudStatus =
      storageKind === 'dropbox' ? dropboxStatus : driveStatus;

    if (activeCloudStatus.syncState === 'conflict') {
      return (
        <AlertTriangle className="h-4 w-4 text-amber-500" strokeWidth={1.6} />
      );
    }

    if (!activeCloudStatus.connected || !activeCloudStatus.isOnline) {
      return (
        <span className="relative inline-flex items-center justify-center">
          <CloudOff
            className="h-4 w-4 text-[var(--text-muted)]"
            strokeWidth={1.6}
          />
          {activeCloudStatus.dirtyCount > 0 && (
            <span className="absolute -right-1 -top-0.5 h-1.5 w-1.5 rounded-full bg-amber-500" />
          )}
        </span>
      );
    }

    if (activeCloudStatus.syncState === 'syncing') {
      return (
        <RefreshCw
          className="h-4 w-4 animate-spin text-[var(--accent)]"
          strokeWidth={1.6}
        />
      );
    }

    if (
      activeCloudStatus.syncState === 'pending' ||
      activeCloudStatus.dirtyCount > 0
    ) {
      return (
        <span className="relative inline-flex items-center justify-center">
          <Cloud
            className="h-4 w-4 text-[var(--text-secondary)]"
            strokeWidth={1.6}
          />
          <span className="absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-amber-500" />
        </span>
      );
    }

    if (activeCloudStatus.syncState === 'error') {
      return (
        <AlertTriangle className="h-4 w-4 text-rose-500" strokeWidth={1.6} />
      );
    }

    return (
      <span className="relative inline-flex items-center justify-center">
        <Cloud
          className="h-4 w-4 text-[var(--text-secondary)]"
          strokeWidth={1.6}
        />
        <Check
          className="absolute -bottom-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-[var(--editor-bg)] text-[var(--accent)]"
          strokeWidth={2}
        />
      </span>
    );
  };

  const getSyncStatusLabel = () => {
    const s = t.editor.syncStatus;
    if (storageKind === 'local') {
      if (driveStatus.syncState === 'syncing') {
        return s.localSaving;
      }
      if (driveStatus.syncState === 'pending' || driveStatus.dirtyCount > 0) {
        return settings.autoSaveEnabled
          ? s.localPendingAuto(
              driveStatus.dirtyCount,
              settings.autoSaveIntervalSec
            )
          : s.localPendingManual(driveStatus.dirtyCount);
      }
      return settings.autoSaveEnabled
        ? s.localSavedAuto(settings.autoSaveIntervalSec)
        : s.localSavedManual;
    }
    const isDropbox = storageKind === 'dropbox';
    const activeCloudStatus = isDropbox ? dropboxStatus : driveStatus;
    const hasCloudMapping = isDropbox
      ? Boolean(dropboxMapping)
      : Boolean(driveMapping);

    if (activeCloudStatus.syncState === 'conflict') {
      return s.conflictDetected;
    }
    if (!activeCloudStatus.connected && !hasCloudMapping) {
      return s.noCloudProject;
    }
    if (!activeCloudStatus.connected || !activeCloudStatus.isOnline) {
      return activeCloudStatus.dirtyCount > 0
        ? s.offlineDirty(activeCloudStatus.dirtyCount)
        : s.offlineClean;
    }
    if (activeCloudStatus.syncState === 'syncing') {
      return isDropbox ? s.syncingDropbox : s.syncingDrive;
    }
    if (
      activeCloudStatus.syncState === 'pending' ||
      activeCloudStatus.dirtyCount > 0
    ) {
      return settings.autoSaveEnabled
        ? s.drivePendingAuto(
            activeCloudStatus.dirtyCount,
            settings.autoSaveIntervalSec
          )
        : s.drivePendingManual(activeCloudStatus.dirtyCount);
    }
    if (activeCloudStatus.syncState === 'error') {
      return activeCloudStatus.errorMessage || s.syncErrorRetry;
    }
    return settings.autoSaveEnabled
      ? s.driveSyncedAuto(settings.autoSaveIntervalSec)
      : s.driveSyncedManual;
  };

  const getShortFooterSyncInfo = (): { label: string; dotClass: string } => {
    const short = t.editor.footerSyncShort;
    if (storageKind === 'local') {
      if (driveStatus.syncState === 'syncing') {
        return { label: short.saving, dotClass: 'bg-[var(--accent)] animate-pulse' };
      }
      if (driveStatus.syncState === 'pending' || driveStatus.dirtyCount > 0) {
        return {
          label: short.pending(driveStatus.dirtyCount),
          dotClass: 'bg-amber-500',
        };
      }
      return {
        label: settings.autoSaveEnabled ? short.savedAuto : short.savedManual,
        dotClass: 'bg-[var(--accent)]',
      };
    }

    const activeCloudStatus =
      storageKind === 'dropbox' ? dropboxStatus : driveStatus;

    if (activeCloudStatus.syncState === 'conflict') {
      return { label: short.conflict, dotClass: 'bg-amber-500' };
    }
    if (!activeCloudStatus.connected || !activeCloudStatus.isOnline) {
      return {
        label: short.offline(activeCloudStatus.dirtyCount),
        dotClass:
          activeCloudStatus.dirtyCount > 0
            ? 'bg-amber-500'
            : 'bg-[var(--text-muted)]/60',
      };
    }
    if (activeCloudStatus.syncState === 'syncing') {
      return {
        label: short.saving,
        dotClass: 'bg-[var(--accent)] animate-pulse',
      };
    }
    if (
      activeCloudStatus.syncState === 'pending' ||
      activeCloudStatus.dirtyCount > 0
    ) {
      return {
        label: short.pending(activeCloudStatus.dirtyCount),
        dotClass: 'bg-amber-500',
      };
    }
    if (activeCloudStatus.syncState === 'error') {
      return { label: short.error, dotClass: 'bg-rose-500' };
    }
    return {
      label: settings.autoSaveEnabled ? short.savedAuto : short.savedManual,
      dotClass: 'bg-[var(--accent)]',
    };
  };

  const handleSyncButtonAction = () => {
    setIsQuickMenuOpen(false);
    if (storageKind === 'local' && driveStatus.dirtyCount > 0) {
      void syncNow();
    } else {
      const cloudStatus =
        storageKind === 'dropbox' ? dropboxStatus : driveStatus;
      if (
        cloudStatus.connected &&
        cloudStatus.isOnline &&
        cloudStatus.dirtyCount > 0
      ) {
        void syncNow();
      }
    }
    setShowSyncToast((prev) => !prev);
    setTimeout(() => setShowSyncToast(false), 2600);
  };

  const footerSync = getShortFooterSyncInfo();

  return (
    <main
      onTouchStart={handleScreenTouchOrPointer}
      onMouseMove={handleMouseMove}
      onWheel={handleWheel}
      style={{
        backgroundColor: 'var(--editor-bg)',
        color: 'var(--editor-text)',
      }}
      className="relative flex h-full w-full flex-col transition-colors duration-150"
    >
      {/* Top Editorial Header with Breadcrumb + Minimal Icon Bar */}
      <header
        className={`z-20 flex min-h-[48px] shrink-0 items-center gap-2 border-b border-[var(--divider)] px-3 py-1.5 transition-all duration-300 ease-out md:px-6 ${
          isDistractionFree
            ? 'pointer-events-none -translate-y-2 border-transparent opacity-0'
            : 'translate-y-0 opacity-100'
        }`}
      >
        {/* Left: Sidebar Toggle Button */}
        <button
          type="button"
          onClick={handleSidebarButtonClick}
          aria-label={t.editor.sidebarToggleAria}
          title={t.editor.sidebarToggleTitle}
          className="-ml-1 flex min-h-[38px] min-w-[36px] shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)] md:min-h-[32px] md:min-w-[32px]"
        >
          <PanelLeft className="h-4 w-4" strokeWidth={1.6} />
        </button>

        {/* Center-Left: Breadcrumb Trail (Folder › Sheet) */}
        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 flex-1 items-center gap-1 text-[12.5px] text-[var(--text-muted)]"
        >
          {breadcrumbFolderName && (
            <span className="truncate">{breadcrumbFolderName}</span>
          )}
          {breadcrumbFolderName && focusedSlotSheet && (
            <ChevronRight
              className="h-3 w-3 shrink-0 opacity-60"
              strokeWidth={1.6}
            />
          )}
          {focusedSlotSheet && (
            <span className="truncate font-medium text-[var(--text-primary)]">
              {focusedSlotSheet.title || t.common.untitled}
            </span>
          )}
        </nav>

        {/* Right: Crisp Editorial Tool Buttons */}
        <div className="flex shrink-0 items-center gap-0.5">
          {/* In-Document Find & Replace Toggle */}
          <button
            type="button"
            data-testid="editor-header-find-btn"
            disabled={!focusedSlotSheet}
            onClick={() => {
              setIsQuickMenuOpen(false);
              toggleFindForSlot(activeSlot);
            }}
            aria-label={t.editor.findReplaceAria}
            title={t.editor.findReplaceTitle}
            className={`flex min-h-[38px] min-w-[36px] items-center justify-center rounded-md transition-colors disabled:opacity-35 md:min-h-[32px] md:min-w-[32px] ${
              findStates[activeSlot].open
                ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Search className="h-4 w-4" strokeWidth={1.6} />
          </button>

          {/* Tablet / Desktop Split View Controls (>= 768px) */}
          {isTabletOrDesktop && (
            <>
              <button
                type="button"
                data-testid="split-view-toggle-btn"
                onClick={() => {
                  setIsQuickMenuOpen(false);
                  toggleSplitView();
                }}
                aria-label={t.editor.splitViewToggleAria}
                title={t.editor.splitViewToggleTitle}
                aria-pressed={effectiveSplitView}
                className={`flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md transition-colors ${
                  effectiveSplitView
                    ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {splitDirection === 'horizontal' ? (
                  <Rows2 className="h-4 w-4" strokeWidth={1.6} />
                ) : (
                  <Columns2 className="h-4 w-4" strokeWidth={1.6} />
                )}
              </button>

              {effectiveSplitView && (
                <button
                  type="button"
                  data-testid="split-direction-toggle-btn"
                  onClick={() => {
                    setIsQuickMenuOpen(false);
                    setSplitDirection(
                      splitDirection === 'vertical' ? 'horizontal' : 'vertical'
                    );
                  }}
                  aria-label={
                    splitDirection === 'vertical'
                      ? t.editor.splitDirectionHorizontal
                      : t.editor.splitDirectionVertical
                  }
                  title={
                    splitDirection === 'vertical'
                      ? t.editor.splitDirectionHorizontal
                      : t.editor.splitDirectionVertical
                  }
                  className="flex min-h-[28px] items-center gap-1 rounded-md border border-[var(--divider)] px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
                >
                  {splitDirection === 'vertical' ? (
                    <Rows2
                      className="h-3.5 w-3.5 text-[var(--accent)]"
                      strokeWidth={1.6}
                    />
                  ) : (
                    <Columns2
                      className="h-3.5 w-3.5 text-[var(--accent)]"
                      strokeWidth={1.6}
                    />
                  )}
                  <span className="hidden lg:inline">
                    {splitDirection === 'vertical'
                      ? t.editor.splitDirectionVertical
                      : t.editor.splitDirectionHorizontal}
                  </span>
                </button>
              )}
            </>
          )}

          {/* Quick Writing Focus Toggle Menu Button */}
          <button
            type="button"
            onClick={() => setIsQuickMenuOpen((prev) => !prev)}
            aria-label={t.editor.quickFocusAria}
            title={t.editor.quickFocusTitle}
            className={`relative flex min-h-[38px] min-w-[36px] items-center justify-center rounded-md transition-colors md:min-h-[32px] md:min-w-[32px] ${
              isQuickMenuOpen || hasActiveFocusFeature
                ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" strokeWidth={1.6} />
            {hasActiveFocusFeature && !isQuickMenuOpen && (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            )}
          </button>

          {/* Synopsis & Document Notes Floating Card Pin Button */}
          <button
            type="button"
            disabled={!focusedSlotSheet}
            onClick={() => {
              setIsQuickMenuOpen(false);
              if (activeSlot === 'secondary') {
                setIsSecondaryInspectorOpen((prev) => !prev);
              } else {
                toggleInspector();
              }
            }}
            aria-label={t.editor.synopsisNotesAria}
            title={t.editor.synopsisNotesTitle}
            className={`relative flex min-h-[38px] min-w-[36px] items-center justify-center rounded-md transition-colors disabled:opacity-35 md:min-h-[32px] md:min-w-[32px] ${
              isFocusedSlotInspectorOpen
                ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Pin className="h-4 w-4" strokeWidth={1.6} />
            {hasNotesOrSynopsis && !isFocusedSlotInspectorOpen && (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            )}
          </button>

          {/* Full-Canvas Focus Mode Toggle */}
          {isTabletOrDesktop && (
            <button
              type="button"
              onClick={() => {
                setIsQuickMenuOpen(false);
                setDesktopLayout(isFocusLayout ? 'three-pane' : 'editor-only');
              }}
              aria-label={t.editor.distractionFreeAria}
              title={t.editor.distractionFreeTitle}
              aria-pressed={isFocusLayout}
              className={`flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md transition-colors ${
                isFocusLayout
                  ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isFocusLayout ? (
                <Minimize2 className="h-4 w-4" strokeWidth={1.6} />
              ) : (
                <Maximize2 className="h-4 w-4" strokeWidth={1.6} />
              )}
            </button>
          )}

          {/* Sync Status Button */}
          <button
            type="button"
            onClick={handleSyncButtonAction}
            aria-label={t.editor.syncStatusAria}
            title={getSyncStatusLabel()}
            className="flex min-h-[38px] min-w-[36px] items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)] md:min-h-[32px] md:min-w-[32px]"
          >
            {renderSyncIcon()}
          </button>

          {/* Preferences Modal Button */}
          <button
            type="button"
            onClick={() => {
              setIsQuickMenuOpen(false);
              setSettingsOpen(true);
            }}
            aria-label={t.editor.openSettingsAria}
            title={t.editor.openSettingsTitle}
            className="flex min-h-[38px] min-w-[36px] items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)] md:min-h-[32px] md:min-w-[32px]"
          >
            <Settings className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>
      </header>

      {/* Quick Writing Focus Toggle Popover */}
      {isQuickMenuOpen && !isDistractionFree && (
        <div
          style={{
            backgroundColor:
              'color-mix(in srgb, var(--surface-editor) 96%, transparent)',
          }}
          className="absolute right-3 top-12 z-30 w-72 rounded-xl border border-[var(--divider)] p-3 shadow-xl backdrop-blur-xl sm:right-6"
        >
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {t.editor.quickPopoverTitle}
            </span>
            <button
              type="button"
              onClick={() => {
                setIsQuickMenuOpen(false);
                setSettingsOpen(true);
              }}
              className="text-[11px] font-medium text-[var(--accent)] hover:underline"
            >
              {t.editor.allSettingsButton}
            </button>
          </div>

          <div className="space-y-1">
            {/* Typewriter Mode Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={typewriterMode}
              onClick={toggleTypewriterMode}
              className="flex min-h-[42px] w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[var(--binder-hover)]"
            >
              <span className="flex items-center gap-2.5">
                <AlignVerticalJustifyCenter
                  className="h-4 w-4 text-[var(--accent)]"
                  strokeWidth={1.6}
                />
                <span>
                  <span className="block text-xs font-medium text-[var(--text-primary)]">
                    {t.editor.typewriterTitle}
                  </span>
                  <span className="block text-[10px] text-[var(--text-muted)]">
                    {t.editor.typewriterDesc}
                  </span>
                </span>
              </span>
              <span
                className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                  typewriterMode
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--divider)]'
                }`}
              >
                <span
                  className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    typewriterMode ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>

            {/* Paragraph Focus Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={paragraphFocus}
              onClick={toggleParagraphFocus}
              className="flex min-h-[42px] w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[var(--binder-hover)]"
            >
              <span className="flex items-center gap-2.5">
                <Eye
                  className="h-4 w-4 text-[var(--accent)]"
                  strokeWidth={1.6}
                />
                <span>
                  <span className="block text-xs font-medium text-[var(--text-primary)]">
                    {t.editor.paragraphFocusTitle}
                  </span>
                  <span className="block text-[10px] text-[var(--text-muted)]">
                    {t.editor.paragraphFocusDesc}
                  </span>
                </span>
              </span>
              <span
                className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                  paragraphFocus
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--divider)]'
                }`}
              >
                <span
                  className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    paragraphFocus ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>

            {/* Smart Punctuation Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={smartPunctuation}
              onClick={toggleSmartPunctuation}
              className="flex min-h-[42px] w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[var(--binder-hover)]"
            >
              <span className="flex items-center gap-2.5">
                <Quote
                  className="h-4 w-4 text-[var(--accent)]"
                  strokeWidth={1.6}
                />
                <span>
                  <span className="block text-xs font-medium text-[var(--text-primary)]">
                    {t.editor.smartPunctTitle}
                  </span>
                  <span className="block text-[10px] text-[var(--text-muted)]">
                    {t.editor.smartPunctDesc}
                  </span>
                </span>
              </span>
              <span
                className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                  smartPunctuation
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--divider)]'
                }`}
              >
                <span
                  className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    smartPunctuation ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>
          </div>

          <div className="my-2.5 h-px bg-[var(--divider)]" />

          {/* Counter Mode Quick Selector */}
          <div className="px-1">
            <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
              {t.editor.counterDisplayHeading}
            </span>
            <div className="space-y-0.5">
              {counterModeOptions.map((opt) => {
                const selected = settings.counterMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateSettings({ counterMode: opt.id })}
                    className={`flex min-h-[32px] w-full items-center justify-between rounded-md px-2 text-xs transition-colors ${
                      selected
                        ? 'bg-[var(--selection-bg)] font-semibold text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--binder-hover)]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {selected && <Check className="h-3.5 w-3.5" strokeWidth={1.8} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Subtle Sync Status Popover */}
      {showSyncToast && !isDistractionFree && (
        <div className="pointer-events-none absolute right-4 top-12 z-30 rounded-md border border-[var(--divider)] bg-[var(--surface-editor)] px-3 py-1.5 text-xs text-[var(--text-secondary)] shadow-md">
          {getSyncStatusLabel()}
        </div>
      )}

      {/* Single or Dual Split Editor Workspace */}
      <div
        data-testid="editor-split-container"
        data-split-direction={effectiveSplitView ? splitDirection : 'single'}
        className={`flex min-h-0 min-w-0 flex-1 ${
          effectiveSplitView && splitDirection === 'horizontal'
            ? 'flex-col'
            : 'flex-row'
        }`}
      >
        <SingleEditorCanvas
          slot="primary"
          sheet={primarySheet}
          doc={primaryDoc}
          isSplitMode={effectiveSplitView}
          isActiveSlot={activeSlot === 'primary'}
          selectableSheets={selectableSheets}
          isSlotInspectorOpen={isInspectorOpen}
          onToggleSlotInspector={toggleInspector}
          onCloseSlotInspector={() => setInspectorOpen(false)}
          findState={findStates.primary}
          onToggleFind={() => toggleFindForSlot('primary')}
          onCloseFind={() => closeFindForSlot('primary')}
          onActivateSlot={() => setActiveSplitPane('primary')}
          onSelectSlotSheet={(uuid) => selectSheet(uuid, false, 'primary')}
          onRegisterHandle={registerHandle}
          hasOpenProject={hasOpenProject}
          binder={binder}
          selectedFolderId={selectedFolderId}
          smartPunctuation={smartPunctuation}
          typewriterMode={typewriterMode}
          paragraphFocus={paragraphFocus}
          isDistractionFree={isDistractionFree}
          isQuickMenuOpen={isQuickMenuOpen}
          layoutMeasureKey={layoutMeasureKey}
          counterMode={settings.counterMode}
          locale={locale}
          onDismissQuickMenu={() => setIsQuickMenuOpen(false)}
          setDistractionFree={setDistractionFree}
          renameBinderItem={renameBinderItem}
          updateSheetContent={updateSheetContent}
          updateSheetSynopsis={updateSheetSynopsis}
          updateSheetNotes={updateSheetNotes}
          addTextSheet={addTextSheet}
          setProjectExplorerOpen={setProjectExplorerOpen}
          cycleCounterMode={cycleCounterMode}
        />

        {effectiveSplitView && (
          <div
            className={`flex min-h-0 min-w-0 flex-1 ${
              splitDirection === 'horizontal'
                ? 'border-t border-[var(--divider)]'
                : 'border-l border-[var(--divider)]'
            }`}
          >
            <SingleEditorCanvas
              slot="secondary"
              sheet={secondarySheet}
              doc={secondaryDoc}
              isSplitMode={true}
              isActiveSlot={activeSlot === 'secondary'}
              selectableSheets={selectableSheets}
              isSlotInspectorOpen={isSecondaryInspectorOpen}
              onToggleSlotInspector={() =>
                setIsSecondaryInspectorOpen((prev) => !prev)
              }
              onCloseSlotInspector={() => setIsSecondaryInspectorOpen(false)}
              findState={findStates.secondary}
              onToggleFind={() => toggleFindForSlot('secondary')}
              onCloseFind={() => closeFindForSlot('secondary')}
              onActivateSlot={() => setActiveSplitPane('secondary')}
              onSelectSlotSheet={(uuid) =>
                selectSheet(uuid, false, 'secondary')
              }
              onCloseSplitPane={() => setSplitView(false)}
              onRegisterHandle={registerHandle}
              hasOpenProject={hasOpenProject}
              binder={binder}
              selectedFolderId={selectedFolderId}
              smartPunctuation={smartPunctuation}
              typewriterMode={typewriterMode}
              paragraphFocus={paragraphFocus}
              isDistractionFree={isDistractionFree}
              isQuickMenuOpen={isQuickMenuOpen}
              layoutMeasureKey={layoutMeasureKey}
              counterMode={settings.counterMode}
              locale={locale}
              onDismissQuickMenu={() => setIsQuickMenuOpen(false)}
              setDistractionFree={setDistractionFree}
              renameBinderItem={renameBinderItem}
              updateSheetContent={updateSheetContent}
              updateSheetSynopsis={updateSheetSynopsis}
              updateSheetNotes={updateSheetNotes}
              addTextSheet={addTextSheet}
              setProjectExplorerOpen={setProjectExplorerOpen}
              cycleCounterMode={cycleCounterMode}
            />
          </div>
        )}
      </div>

      {/* Bottom Manuscript Status Footer */}
      {focusedSlotSheet && focusedSlotDoc && (
        <footer
          className={`z-10 flex shrink-0 items-center justify-between border-t border-[var(--divider)] px-4 py-1.5 text-[11px] tabular-nums text-[var(--text-muted)] transition-opacity duration-300 md:px-6 ${
            isDistractionFree
              ? 'opacity-45 hover:opacity-100'
              : 'opacity-100'
          }`}
        >
          <button
            type="button"
            onClick={cycleCounterMode}
            title={t.editor.counterBadgeTitle}
            className="-ml-1.5 inline-flex min-h-[28px] items-center gap-1.5 rounded px-1.5 py-0.5 text-left transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
          >
            <span>
              {formatCounter(
                focusedSlotDoc.content,
                settings.counterMode,
                locale
              )}
            </span>
          </button>

          <button
            type="button"
            onClick={handleSyncButtonAction}
            title={getSyncStatusLabel()}
            className="-mr-1.5 inline-flex min-h-[28px] items-center gap-1.5 rounded px-1.5 py-0.5 transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${footerSync.dotClass}`}
            />
            <span className="truncate">{footerSync.label}</span>
          </button>
        </footer>
      )}
    </main>
  );
};
