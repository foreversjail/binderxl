import { Extension, RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
} from '@codemirror/view';

const activeParagraphDecoration = Decoration.line({
  attributes: { class: 'cm-active-paragraph' },
});

function buildActiveParagraphDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const head = view.state.selection.main.head;
  const activeLine = view.state.doc.lineAt(head);
  builder.add(activeLine.from, activeLine.from, activeParagraphDecoration);
  return builder.finish();
}

/**
 * CodeMirror 6 extension for Paragraph Focus mode.
 * Marks the currently active paragraph (.cm-line containing the caret) with
 * `.cm-active-paragraph` so CSS keeps it at opacity: 1 while dimming inactive paragraphs.
 */
export function createParagraphFocusExtension(enabled: boolean): Extension {
  if (!enabled) return [];

  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildActiveParagraphDecorations(view);
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildActiveParagraphDecorations(update.view);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );
}
