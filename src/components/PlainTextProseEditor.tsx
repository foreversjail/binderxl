import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  Compartment,
  EditorSelection,
  EditorState,
  Transaction,
} from '@codemirror/state';
import {
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
  ViewUpdate,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  insertTab,
} from '@codemirror/commands';
import {
  applyInlineFormatSpansEffect,
  createInlineFormatExtension,
  getActiveSelectionMarks,
  getInlineFormatSpans,
  inlineFormatKeymap,
  inlineFormatStateField,
  mapInlineFormatSpansThroughChanges,
  sliceRelativeInlineFormats,
  syncExternalInlineFormatsEffect,
  toggleSelectionInlineFormat,
} from '../lib/editor/inlineFormatExtension';
import { createParagraphFocusExtension } from '../lib/editor/paragraphFocusExtension';
import {
  createSearchHighlightExtension,
  EMPTY_SEARCH_HIGHLIGHT,
  SearchHighlightState,
  setSearchHighlightEffect,
  TextMatchRange,
} from '../lib/editor/searchHighlightExtension';
import { createSmartPunctuationExtension } from '../lib/editor/smartPunctuation';
import { useI18n } from '../lib/i18n';
import {
  areInlineFormatSpansEqual,
  InlineFormatMark,
  InlineFormatSpan,
  normalizeInlineFormatSpans,
} from '../lib/scrivener/rtfCodec';

let internalFormattedClipboard: {
  text: string;
  spans: InlineFormatSpan[];
} | null = null;

export interface PlainTextProseEditorHandle {
  focus: () => void;
  getView: () => EditorView | null;
  toggleInlineFormat: (mark: InlineFormatMark) => boolean;
  replaceRange: (from: number, to: number, insert: string) => void;
  replaceAllRanges: (ranges: TextMatchRange[], insert: string) => void;
}

interface PlainTextProseEditorProps {
  value: string;
  formats?: InlineFormatSpan[];
  placeholder?: string;
  smartPunctuation?: boolean;
  paragraphFocus?: boolean;
  searchHighlight?: SearchHighlightState;
  onChange: (nextPlainText: string, nextFormats: InlineFormatSpan[]) => void;
  onUserTyping?: () => void;
  onCaretActivity?: (view: EditorView) => void;
  onFocusChange?: (focused: boolean) => void;
  layoutMeasureKey?: string;
}

interface BubbleMenuState {
  visible: boolean;
  left: number;
  top: number;
  placement: 'above' | 'below';
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

const INITIAL_BUBBLE_STATE: BubbleMenuState = {
  visible: false,
  left: 120,
  top: 0,
  placement: 'above',
  bold: false,
  italic: false,
  underline: false,
};

const BUBBLE_HALF_WIDTH_PX = 68;

function computeSelectionBubbleGeometry(
  view: EditorView,
  hostEl: HTMLElement
): { left: number; top: number; placement: 'above' | 'below' } {
  const sel = view.state.selection.main;
  const hostRect = hostEl.getBoundingClientRect();
  const fallbackWidth = hostRect.width > 0 ? hostRect.width : 320;

  let selectionTopViewport: number | null = null;
  let selectionBottomViewport: number | null = null;
  let centerXViewport: number | null = null;

  if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
    const domSel = window.getSelection();
    if (
      domSel &&
      domSel.rangeCount > 0 &&
      !domSel.isCollapsed &&
      domSel.anchorNode &&
      hostEl.contains(domSel.anchorNode)
    ) {
      try {
        const range = domSel.getRangeAt(0);
        const clientRects = range.getClientRects();
        if (clientRects.length === 1) {
          const r = clientRects[0];
          if (r.width > 0 || r.height > 0) {
            selectionTopViewport = r.top;
            selectionBottomViewport = r.bottom;
            centerXViewport = (r.left + r.right) / 2;
          }
        } else if (clientRects.length > 1) {
          const bounding = range.getBoundingClientRect();
          if (bounding.width > 0 || bounding.height > 0) {
            selectionTopViewport = bounding.top;
            selectionBottomViewport = bounding.bottom;
            centerXViewport = (bounding.left + bounding.right) / 2;
          }
        }
      } catch {
        // Fallback to CodeMirror coordsAtPos below
      }
    }
  }

  if (selectionTopViewport === null || centerXViewport === null) {
    try {
      const startCoords = view.coordsAtPos(sel.from);
      const endCoords = view.coordsAtPos(sel.to);
      if (
        startCoords &&
        endCoords &&
        (startCoords.top !== 0 ||
          startCoords.bottom !== 0 ||
          startCoords.left !== 0 ||
          endCoords.right !== 0)
      ) {
        selectionTopViewport = Math.min(startCoords.top, endCoords.top);
        selectionBottomViewport = Math.max(
          startCoords.bottom,
          endCoords.bottom
        );
        const isSingleLine = Math.abs(startCoords.top - endCoords.top) < 6;
        centerXViewport = isSingleLine
          ? (startCoords.left + endCoords.right) / 2
          : hostRect.left + fallbackWidth / 2;
      }
    } catch {
      // Headless / JSDOM fallback below
    }
  }

  if (
    selectionTopViewport === null ||
    selectionBottomViewport === null ||
    centerXViewport === null
  ) {
    return {
      left: fallbackWidth / 2,
      top: -10,
      placement: 'above',
    };
  }

  let relativeLeft = centerXViewport - hostRect.left;
  if (fallbackWidth > BUBBLE_HALF_WIDTH_PX * 2 + 16) {
    relativeLeft = Math.max(
      BUBBLE_HALF_WIDTH_PX + 8,
      Math.min(relativeLeft, fallbackWidth - BUBBLE_HALF_WIDTH_PX - 8)
    );
  } else {
    relativeLeft = fallbackWidth / 2;
  }

  const scrollContainer = hostEl.closest('.overflow-y-auto');
  const containerTopViewport = scrollContainer
    ? scrollContainer.getBoundingClientRect().top
    : 0;
  const hasRoomAbove = selectionTopViewport - containerTopViewport >= 52;

  if (!hasRoomAbove) {
    return {
      left: relativeLeft,
      top: selectionBottomViewport - hostRect.top + 10,
      placement: 'below',
    };
  }

  return {
    left: relativeLeft,
    top: selectionTopViewport - hostRect.top - 10,
    placement: 'above',
  };
}

const minimalBaseTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    color: 'var(--editor-text)',
    fontSize: 'var(--editor-font-size)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-scroller': {
    overflow: 'visible',
    fontFamily: 'var(--editor-font-family)',
    lineHeight: 'var(--editor-line-height)',
  },
  '.cm-content': {
    padding: '0',
    minHeight: '360px',
    fontFamily: 'var(--editor-font-family)',
    fontSize: 'var(--editor-font-size)',
    lineHeight: 'var(--editor-line-height)',
    color: 'var(--editor-text)',
    caretColor: 'var(--editor-accent)',
  },
  '.cm-line': {
    padding: '0',
  },
});

/**
 * CodeMirror 6 Prose Editor with inline RTF formatting (Bold / Italic / Underline) & Floating Bubble Menu:
 * - Individual block rendering (`.cm-line`) for `--para-spacing` & `--text-indent`
 * - Inline character formatting decorations (`.cm-inline-bold`, `.cm-inline-italic`, `.cm-inline-underline`)
 * - Floating Capsule Bubble Menu (`B | I | U`) appearing smoothly above non-empty text selections
 * - Real-time Smart Punctuation (`...` -> `…`, `--` -> `―`, smart quotes `“”‘’`)
 * - Paragraph Focus (`cm-active-paragraph` decoration)
 * - Caret activity reporting for Typewriter Scrolling
 * - In-document Find & Replace highlight decorations & Undo-safe range replacement
 */
export const PlainTextProseEditor = forwardRef<
  PlainTextProseEditorHandle,
  PlainTextProseEditorProps
>(
  (
    {
      value,
      formats,
      placeholder = '여기에 문장을 적어 내려가세요...',
      smartPunctuation = true,
      paragraphFocus = false,
      searchHighlight = EMPTY_SEARCH_HIGHLIGHT,
      onChange,
      onUserTyping,
      onCaretActivity,
      onFocusChange,
      layoutMeasureKey,
    },
    ref
  ) => {
    const { t } = useI18n();
    const hostRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const placeholderCompartmentRef = useRef(new Compartment());
    const smartPunctCompartmentRef = useRef(new Compartment());
    const paraFocusCompartmentRef = useRef(new Compartment());

    const [bubble, setBubble] = useState<BubbleMenuState>(INITIAL_BUBBLE_STATE);
    const isPointerDraggingRef = useRef(false);
    const isBubbleInteractingRef = useRef(false);

    const onChangeRef = useRef(onChange);
    const onUserTypingRef = useRef(onUserTyping);
    const onCaretActivityRef = useRef(onCaretActivity);
    const onFocusChangeRef = useRef(onFocusChange);
    const isApplyingExternalRef = useRef(false);

    onChangeRef.current = onChange;
    onUserTypingRef.current = onUserTyping;
    onCaretActivityRef.current = onCaretActivity;
    onFocusChangeRef.current = onFocusChange;

    const refreshBubbleMenu = useCallback((view: EditorView | null) => {
      const hostEl = hostRef.current;
      if (!view || !hostEl || !view.dom.isConnected) {
        setBubble((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      const sel = view.state.selection.main;
      const shouldShow =
        !sel.empty &&
        !isPointerDraggingRef.current &&
        (view.hasFocus || isBubbleInteractingRef.current);

      if (!shouldShow) {
        setBubble((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      const activeMarks = getActiveSelectionMarks(view.state);
      const geometry = computeSelectionBubbleGeometry(view, hostEl);

      setBubble({
        visible: true,
        left: geometry.left,
        top: geometry.top,
        placement: geometry.placement,
        bold: activeMarks.bold,
        italic: activeMarks.italic,
        underline: activeMarks.underline,
      });
    }, []);

    const handleFormatToggle = useCallback(
      (mark: InlineFormatMark) => {
        const view = viewRef.current;
        if (!view) return false;
        const applied = toggleSelectionInlineFormat(view, mark);
        if (applied) {
          view.focus();
          refreshBubbleMenu(view);
        }
        return applied;
      },
      [refreshBubbleMenu]
    );

    useImperativeHandle(ref, () => ({
      focus: () => {
        viewRef.current?.focus();
      },
      getView: () => viewRef.current,
      toggleInlineFormat: (mark: InlineFormatMark) => handleFormatToggle(mark),
      replaceRange: (from: number, to: number, insert: string) => {
        const view = viewRef.current;
        if (!view) return;
        const docLen = view.state.doc.length;
        const safeFrom = Math.max(0, Math.min(from, docLen));
        const safeTo = Math.max(safeFrom, Math.min(to, docLen));
        view.dispatch({
          changes: { from: safeFrom, to: safeTo, insert },
          selection: EditorSelection.cursor(safeFrom + insert.length),
        });
      },
      replaceAllRanges: (ranges: TextMatchRange[], insert: string) => {
        const view = viewRef.current;
        if (!view || ranges.length === 0) return;
        const docLen = view.state.doc.length;
        const changes = ranges
          .filter((r) => r.from >= 0 && r.to <= docLen && r.from <= r.to)
          .map((r) => ({ from: r.from, to: r.to, insert }));
        if (changes.length === 0) return;
        view.dispatch({ changes });
      },
    }));

    useEffect(() => {
      if (!hostRef.current) return;

      const updateListener = EditorView.updateListener.of(
        (update: ViewUpdate) => {
          if (update.focusChanged) {
            onFocusChangeRef.current?.(update.view.hasFocus);
          }

          if (!isApplyingExternalRef.current) {
            const prevSpans =
              update.startState.field(inlineFormatStateField, false)?.spans ??
              [];
            const nextSpans =
              update.state.field(inlineFormatStateField, false)?.spans ?? [];
            const formatsChanged = !areInlineFormatSpansEqual(
              prevSpans,
              nextSpans
            );

            if (update.docChanged || formatsChanged) {
              const nextText = update.state.doc.toString();
              if (update.docChanged) {
                onUserTypingRef.current?.();
              }
              onChangeRef.current(nextText, nextSpans);
            }

            if (update.docChanged || update.selectionSet) {
              onCaretActivityRef.current?.(update.view);
            }

            if (
              update.docChanged ||
              update.selectionSet ||
              update.focusChanged ||
              formatsChanged
            ) {
              refreshBubbleMenu(update.view);
            }
          } else if (update.selectionSet || update.focusChanged) {
            refreshBubbleMenu(update.view);
          }
        }
      );

      // Preserve B/I/U spans for in-app copy/cut/paste while stripping external HTML paste to clean plain text
      const clipboardAndPointerHandlers = EditorView.domEventHandlers({
        mousedown(event) {
          if (event.button === 0) {
            isPointerDraggingRef.current = true;
            setBubble((prev) =>
              prev.visible ? { ...prev, visible: false } : prev
            );
          }
          return false;
        },
        copy(_event, view) {
          const sel = view.state.selection.main;
          if (!sel.empty) {
            const selectedText = view.state.sliceDoc(sel.from, sel.to);
            const spans = sliceRelativeInlineFormats(
              getInlineFormatSpans(view.state),
              sel.from,
              sel.to
            );
            internalFormattedClipboard = { text: selectedText, spans };
          }
          return false;
        },
        cut(_event, view) {
          const sel = view.state.selection.main;
          if (!sel.empty) {
            const selectedText = view.state.sliceDoc(sel.from, sel.to);
            const spans = sliceRelativeInlineFormats(
              getInlineFormatSpans(view.state),
              sel.from,
              sel.to
            );
            internalFormattedClipboard = { text: selectedText, spans };
          }
          return false;
        },
        paste(event, view) {
          const text = event.clipboardData?.getData('text/plain');
          if (typeof text === 'string') {
            event.preventDefault();
            const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

            if (
              internalFormattedClipboard &&
              internalFormattedClipboard.text === normalized &&
              internalFormattedClipboard.spans.length > 0
            ) {
              const sel = view.state.selection.main;
              const replaceSpec = view.state.replaceSelection(normalized);
              const tempTr = view.state.update(replaceSpec);
              const mappedExisting = mapInlineFormatSpansThroughChanges(
                getInlineFormatSpans(view.state),
                tempTr.changes,
                tempTr.state.doc.length
              );
              const shiftedClipboardSpans =
                internalFormattedClipboard.spans.map((s) => ({
                  ...s,
                  from: s.from + sel.from,
                  to: s.to + sel.from,
                }));
              const merged = normalizeInlineFormatSpans(
                [...mappedExisting, ...shiftedClipboardSpans],
                tempTr.state.doc.length
              );
              view.dispatch({
                ...replaceSpec,
                effects: applyInlineFormatSpansEffect.of(merged),
              });
              return true;
            }

            view.dispatch(view.state.replaceSelection(normalized));
            return true;
          }
          return false;
        },
      });

      const startState = EditorState.create({
        doc: value,
        extensions: [
          history(),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({
            spellcheck: 'false',
            autocapitalize: 'off',
            autocorrect: 'off',
          }),
          placeholderCompartmentRef.current.of(cmPlaceholder(placeholder)),
          minimalBaseTheme,
          createInlineFormatExtension(formats),
          smartPunctCompartmentRef.current.of(
            createSmartPunctuationExtension(smartPunctuation)
          ),
          paraFocusCompartmentRef.current.of(
            createParagraphFocusExtension(paragraphFocus)
          ),
          createSearchHighlightExtension(),
          clipboardAndPointerHandlers,
          keymap.of([
            ...inlineFormatKeymap,
            { key: 'Tab', run: insertTab },
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          updateListener,
        ],
      });

      const view = new EditorView({
        state: startState,
        parent: hostRef.current,
      });

      viewRef.current = view;

      if (searchHighlight.query) {
        view.dispatch({
          effects: setSearchHighlightEffect.of(searchHighlight),
        });
      }

      const handleGlobalPointerUp = () => {
        if (isPointerDraggingRef.current) {
          isPointerDraggingRef.current = false;
          requestAnimationFrame(() => {
            refreshBubbleMenu(viewRef.current);
          });
        }
      };

      const handleViewportOrScroll = () => {
        if (viewRef.current && !viewRef.current.state.selection.main.empty) {
          refreshBubbleMenu(viewRef.current);
        }
      };

      const scrollParent = hostRef.current.closest('.overflow-y-auto');
      window.addEventListener('mouseup', handleGlobalPointerUp);
      window.addEventListener('pointerup', handleGlobalPointerUp);
      window.addEventListener('resize', handleViewportOrScroll);
      scrollParent?.addEventListener('scroll', handleViewportOrScroll, {
        passive: true,
      });

      return () => {
        window.removeEventListener('mouseup', handleGlobalPointerUp);
        window.removeEventListener('pointerup', handleGlobalPointerUp);
        window.removeEventListener('resize', handleViewportOrScroll);
        scrollParent?.removeEventListener('scroll', handleViewportOrScroll);
        view.destroy();
        viewRef.current = null;
      };
      // Mount once per sheet instance (EditorPane keys by activeSheet.uuid)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Dynamically reconfigure placeholder on locale change
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: placeholderCompartmentRef.current.reconfigure(
          cmPlaceholder(placeholder)
        ),
      });
    }, [placeholder]);

    // Dynamically reconfigure Smart Punctuation on toggle
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: smartPunctCompartmentRef.current.reconfigure(
          createSmartPunctuationExtension(smartPunctuation)
        ),
      });
    }, [smartPunctuation]);

    // Dynamically reconfigure Paragraph Focus on toggle
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: paraFocusCompartmentRef.current.reconfigure(
          createParagraphFocusExtension(paragraphFocus)
        ),
      });
    }, [paragraphFocus]);

    // Dynamically update Find & Replace match highlight decorations
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: setSearchHighlightEffect.of(searchHighlight),
      });
    }, [
      searchHighlight.query,
      searchHighlight.caseSensitive,
      searchHighlight.activeIndex,
      searchHighlight,
    ]);

    // Synchronize external document & formatting updates (including live Split View edits on the same sheet) without disturbing IME composition
    useEffect(() => {
      const view = viewRef.current;
      if (!view || view.composing) return;

      const currentDoc = view.state.doc.toString();
      const currentSpans = getInlineFormatSpans(view.state);
      const incomingSpans = normalizeInlineFormatSpans(
        formats ?? [],
        value.length
      );
      const docDiffers = currentDoc !== value;
      const formatsDiffer = !areInlineFormatSpansEqual(
        currentSpans,
        incomingSpans
      );

      if (docDiffers || formatsDiffer) {
        isApplyingExternalRef.current = true;
        if (docDiffers) {
          const prevAnchor = view.state.selection.main.anchor;
          const prevHead = view.state.selection.main.head;
          const nextAnchor = Math.min(prevAnchor, value.length);
          const nextHead = Math.min(prevHead, value.length);

          view.dispatch({
            changes: {
              from: 0,
              to: currentDoc.length,
              insert: value,
            },
            selection: EditorSelection.range(nextAnchor, nextHead),
            effects: syncExternalInlineFormatsEffect.of(incomingSpans),
            annotations: Transaction.addToHistory.of(false),
          });
        } else {
          view.dispatch({
            effects: syncExternalInlineFormatsEffect.of(incomingSpans),
            annotations: Transaction.addToHistory.of(false),
          });
        }
        isApplyingExternalRef.current = false;
        refreshBubbleMenu(view);
      }
    }, [value, formats, refreshBubbleMenu]);

    // Re-measure CodeMirror line heights whenever typography sliders change
    useEffect(() => {
      viewRef.current?.requestMeasure();
      if (viewRef.current && !viewRef.current.state.selection.main.empty) {
        refreshBubbleMenu(viewRef.current);
      }
    }, [layoutMeasureKey, refreshBubbleMenu]);

    const bubbleTransform =
      bubble.placement === 'above'
        ? bubble.visible
          ? 'translate(-50%, -100%) scale(1)'
          : 'translate(-50%, calc(-100% + 6px)) scale(0.95)'
        : bubble.visible
          ? 'translate(-50%, 0%) scale(1)'
          : 'translate(-50%, -6px) scale(0.95)';

    return (
      <div className="relative w-full">
        {/* Floating Capsule Bubble Menu (B | I | U) — appears smoothly ONLY on non-empty text selection */}
        <div
          role="toolbar"
          aria-label={t.editor.bubbleMenu.toolbarAria}
          aria-hidden={!bubble.visible}
          data-testid="editor-bubble-menu"
          data-visible={bubble.visible ? 'true' : 'false'}
          data-placement={bubble.placement}
          onMouseDown={(e) => {
            // Keep CodeMirror focus & non-empty text selection intact on button click
            e.preventDefault();
            e.stopPropagation();
            isBubbleInteractingRef.current = true;
          }}
          onMouseUp={() => {
            isBubbleInteractingRef.current = false;
          }}
          style={{
            left: `${bubble.left}px`,
            top: `${bubble.top}px`,
            transform: bubbleTransform,
            backgroundColor:
              'color-mix(in srgb, var(--surface-sheets) 94%, var(--editor-text) 6%)',
            boxShadow:
              '0 10px 28px -6px rgba(0, 0, 0, 0.2), 0 2px 8px -2px rgba(0, 0, 0, 0.1)',
          }}
          className={`absolute z-30 flex select-none items-center gap-0.5 rounded-full border border-[var(--divider)] px-1.5 py-1 backdrop-blur-xl transition-[opacity,transform] duration-200 ease-out ${
            bubble.visible
              ? 'pointer-events-auto opacity-100'
              : 'pointer-events-none opacity-0'
          }`}
        >
          <button
            type="button"
            tabIndex={-1}
            data-testid="bubble-btn-bold"
            aria-label={t.editor.bubbleMenu.boldAria}
            aria-pressed={bubble.bold}
            title={t.editor.bubbleMenu.boldTitle}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              isBubbleInteractingRef.current = false;
              handleFormatToggle('bold');
            }}
            className={`flex h-8 min-w-[34px] items-center justify-center rounded-full px-2.5 font-sans text-[13px] font-bold tracking-tight transition-colors ${
              bubble.bold
                ? 'bg-[var(--selection-bg)] text-[var(--accent)] ring-1 ring-[var(--accent)]/35'
                : 'text-[var(--text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
            }`}
          >
            B
          </button>

          <span
            aria-hidden="true"
            className="mx-0.5 h-3.5 w-px shrink-0 bg-[var(--text-muted)]/25"
          />

          <button
            type="button"
            tabIndex={-1}
            data-testid="bubble-btn-italic"
            aria-label={t.editor.bubbleMenu.italicAria}
            aria-pressed={bubble.italic}
            title={t.editor.bubbleMenu.italicTitle}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              isBubbleInteractingRef.current = false;
              handleFormatToggle('italic');
            }}
            className={`flex h-8 min-w-[34px] items-center justify-center rounded-full px-2.5 font-serif text-[14px] italic transition-colors ${
              bubble.italic
                ? 'bg-[var(--selection-bg)] text-[var(--accent)] ring-1 ring-[var(--accent)]/35'
                : 'text-[var(--text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
            }`}
          >
            I
          </button>

          <span
            aria-hidden="true"
            className="mx-0.5 h-3.5 w-px shrink-0 bg-[var(--text-muted)]/25"
          />

          <button
            type="button"
            tabIndex={-1}
            data-testid="bubble-btn-underline"
            aria-label={t.editor.bubbleMenu.underlineAria}
            aria-pressed={bubble.underline}
            title={t.editor.bubbleMenu.underlineTitle}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              isBubbleInteractingRef.current = false;
              handleFormatToggle('underline');
            }}
            className={`flex h-8 min-w-[34px] items-center justify-center rounded-full px-2.5 font-sans text-[13px] font-medium underline decoration-[1.5px] underline-offset-[3px] transition-colors ${
              bubble.underline
                ? 'bg-[var(--selection-bg)] text-[var(--accent)] ring-1 ring-[var(--accent)]/35'
                : 'text-[var(--text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
            }`}
          >
            U
          </button>
        </div>

        <div
          ref={hostRef}
          data-paragraph-focus={paragraphFocus ? 'true' : 'false'}
          className="scriv-prose-editor w-full"
        />
      </div>
    );
  }
);

PlainTextProseEditor.displayName = 'PlainTextProseEditor';
