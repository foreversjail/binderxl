import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { Compartment, EditorSelection, EditorState } from '@codemirror/state';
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
import { createSmartPunctuationExtension } from '../lib/editor/smartPunctuation';
import { createParagraphFocusExtension } from '../lib/editor/paragraphFocusExtension';
import {
  createSearchHighlightExtension,
  EMPTY_SEARCH_HIGHLIGHT,
  SearchHighlightState,
  setSearchHighlightEffect,
  TextMatchRange,
} from '../lib/editor/searchHighlightExtension';

export interface PlainTextProseEditorHandle {
  focus: () => void;
  getView: () => EditorView | null;
  replaceRange: (from: number, to: number, insert: string) => void;
  replaceAllRanges: (ranges: TextMatchRange[], insert: string) => void;
}

interface PlainTextProseEditorProps {
  value: string;
  placeholder?: string;
  smartPunctuation?: boolean;
  paragraphFocus?: boolean;
  searchHighlight?: SearchHighlightState;
  onChange: (nextPlainText: string) => void;
  onUserTyping?: () => void;
  onCaretActivity?: (view: EditorView) => void;
  onFocusChange?: (focused: boolean) => void;
  layoutMeasureKey?: string;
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
 * CodeMirror 6 Plain-Text Block Prose Editor with Step 3 & Step 4 capabilities:
 * - Individual block rendering (`.cm-line`) for `--para-spacing` & `--text-indent`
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
    const hostRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const placeholderCompartmentRef = useRef(new Compartment());
    const smartPunctCompartmentRef = useRef(new Compartment());
    const paraFocusCompartmentRef = useRef(new Compartment());

    const onChangeRef = useRef(onChange);
    const onUserTypingRef = useRef(onUserTyping);
    const onCaretActivityRef = useRef(onCaretActivity);
    const onFocusChangeRef = useRef(onFocusChange);
    const isApplyingExternalRef = useRef(false);

    onChangeRef.current = onChange;
    onUserTypingRef.current = onUserTyping;
    onCaretActivityRef.current = onCaretActivity;
    onFocusChangeRef.current = onFocusChange;

    useImperativeHandle(ref, () => ({
      focus: () => {
        viewRef.current?.focus();
      },
      getView: () => viewRef.current,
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

          if (isApplyingExternalRef.current) return;

          if (update.docChanged) {
            const nextText = update.state.doc.toString();
            onUserTypingRef.current?.();
            onChangeRef.current(nextText);
          }

          if (update.docChanged || update.selectionSet) {
            onCaretActivityRef.current?.(update.view);
          }
        }
      );

      // Ensure pasted content is always stripped to pure plain text
      const plainTextPasteHandler = EditorView.domEventHandlers({
        paste(event, view) {
          const text = event.clipboardData?.getData('text/plain');
          if (typeof text === 'string') {
            event.preventDefault();
            const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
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
          smartPunctCompartmentRef.current.of(
            createSmartPunctuationExtension(smartPunctuation)
          ),
          paraFocusCompartmentRef.current.of(
            createParagraphFocusExtension(paragraphFocus)
          ),
          createSearchHighlightExtension(),
          plainTextPasteHandler,
          keymap.of([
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

      return () => {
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

    // Synchronize external document updates (including live Split View edits on the same sheet) without disturbing IME composition
    useEffect(() => {
      const view = viewRef.current;
      if (!view || view.composing) return;

      const currentDoc = view.state.doc.toString();
      if (currentDoc !== value) {
        const prevAnchor = view.state.selection.main.anchor;
        const prevHead = view.state.selection.main.head;
        const nextAnchor = Math.min(prevAnchor, value.length);
        const nextHead = Math.min(prevHead, value.length);

        isApplyingExternalRef.current = true;
        view.dispatch({
          changes: {
            from: 0,
            to: currentDoc.length,
            insert: value,
          },
          selection: EditorSelection.range(nextAnchor, nextHead),
        });
        isApplyingExternalRef.current = false;
      }
    }, [value]);

    // Re-measure CodeMirror line heights whenever typography sliders change
    useEffect(() => {
      viewRef.current?.requestMeasure();
    }, [layoutMeasureKey]);

    return (
      <div
        ref={hostRef}
        data-paragraph-focus={paragraphFocus ? 'true' : 'false'}
        className="scriv-prose-editor w-full"
      />
    );
  }
);

PlainTextProseEditor.displayName = 'PlainTextProseEditor';
