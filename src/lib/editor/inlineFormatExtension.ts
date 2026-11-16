import { invertedEffects } from '@codemirror/commands';
import {
  ChangeDesc,
  EditorState,
  Extension,
  RangeSetBuilder,
  StateEffect,
  StateField,
} from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, KeyBinding } from '@codemirror/view';
import {
  areInlineFormatSpansEqual,
  InlineFormatMark,
  InlineFormatSpan,
  isFormatActiveInRange,
  normalizeInlineFormatSpans,
  toggleFormatInRange,
} from '../scrivener/rtfCodec';

const FORMAT_DECORATIONS: Record<number, Decoration> = {
  1: Decoration.mark({ class: 'cm-inline-bold' }),
  2: Decoration.mark({ class: 'cm-inline-italic' }),
  3: Decoration.mark({ class: 'cm-inline-bold cm-inline-italic' }),
  4: Decoration.mark({ class: 'cm-inline-underline' }),
  5: Decoration.mark({ class: 'cm-inline-bold cm-inline-underline' }),
  6: Decoration.mark({ class: 'cm-inline-italic cm-inline-underline' }),
  7: Decoration.mark({
    class: 'cm-inline-bold cm-inline-italic cm-inline-underline',
  }),
};

function spanMaskBits(span: InlineFormatSpan): number {
  return (
    (span.bold ? 1 : 0) |
    (span.italic ? 2 : 0) |
    (span.underline ? 4 : 0)
  );
}

function buildInlineFormatDecorations(
  spans: readonly InlineFormatSpan[],
  docLength: number
): DecorationSet {
  if (spans.length === 0 || docLength <= 0) {
    return Decoration.none;
  }

  const builder = new RangeSetBuilder<Decoration>();
  for (const s of spans) {
    const from = Math.max(0, Math.min(s.from, docLength));
    const to = Math.max(from, Math.min(s.to, docLength));
    if (to <= from) continue;
    const deco = FORMAT_DECORATIONS[spanMaskBits(s)];
    if (deco) {
      builder.add(from, to, deco);
    }
  }
  return builder.finish();
}

/**
 * Maps canonical `InlineFormatSpan[]` through a CodeMirror `ChangeDesc`:
 * - Pure boundary insertions (`pos === from` or `pos === to`) stay outside the span so
 *   collapsed-caret typing after/before formatted words never traps the writer in formatting.
 * - Interior insertions expand the span.
 * - Non-empty replacements contained within `[span.from, span.to]` (such as Hangul IME syllable
 *   composition, Smart Punctuation `... -> …`, or Find & Replace on a formatted word) preserve
 *   the span's formatting across the replaced range.
 */
export function mapInlineFormatSpansThroughChanges(
  spans: readonly InlineFormatSpan[],
  changes: ChangeDesc,
  newDocLength: number
): InlineFormatSpan[] {
  if (spans.length === 0 || newDocLength <= 0) return [];
  if (changes.empty) {
    return normalizeInlineFormatSpans(spans, newDocLength);
  }

  const replacements: Array<{
    fromA: number;
    toA: number;
    fromB: number;
    toB: number;
  }> = [];

  changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    if (fromA < toA && fromB < toB) {
      replacements.push({ fromA, toA, fromB, toB });
    }
  });

  const mapped: InlineFormatSpan[] = [];

  for (const s of spans) {
    let startTouchReplacement: { fromB: number } | null = null;
    let endTouchReplacement: { toB: number } | null = null;

    for (let i = 0; i < replacements.length; i += 1) {
      const r = replacements[i];
      if (s.from <= r.fromA && r.toA <= s.to) {
        if (r.fromA === s.from) {
          startTouchReplacement = r;
        }
        if (r.toA === s.to) {
          endTouchReplacement = r;
        }
      }
    }

    const nextFrom = startTouchReplacement
      ? startTouchReplacement.fromB
      : changes.mapPos(s.from, 1);
    const nextTo = endTouchReplacement
      ? endTouchReplacement.toB
      : changes.mapPos(s.to, -1);

    if (nextTo > nextFrom) {
      mapped.push({
        ...s,
        from: nextFrom,
        to: nextTo,
      });
    }
  }

  return normalizeInlineFormatSpans(mapped, newDocLength);
}

/**
 * Dispatched when toggling B / I / U or pasting in-app formatted spans (recorded in Undo/Redo history).
 */
export const applyInlineFormatSpansEffect =
  StateEffect.define<InlineFormatSpan[]>();

/**
 * Dispatched by `invertedEffects` during Undo / Redo to restore exact prior spans.
 */
export const restoreInlineFormatSpansEffect =
  StateEffect.define<InlineFormatSpan[]>();

/**
 * Dispatched when synchronizing external `DocumentData.contentFormats` (e.g. Split View or Cloud pull).
 */
export const syncExternalInlineFormatsEffect =
  StateEffect.define<InlineFormatSpan[]>();

export interface InlineFormatStateValue {
  spans: InlineFormatSpan[];
  decorations: DecorationSet;
}

export const inlineFormatStateField = StateField.define<InlineFormatStateValue>({
  create() {
    return {
      spans: [],
      decorations: Decoration.none,
    };
  },
  update(current, tr) {
    const newDocLen = tr.state.doc.length;
    let nextSpans: InlineFormatSpan[] | null = null;

    for (const effect of tr.effects) {
      if (
        effect.is(syncExternalInlineFormatsEffect) ||
        effect.is(restoreInlineFormatSpansEffect) ||
        effect.is(applyInlineFormatSpansEffect)
      ) {
        nextSpans = normalizeInlineFormatSpans(effect.value, newDocLen);
      }
    }

    if (nextSpans === null) {
      if (!tr.docChanged) {
        return current;
      }
      nextSpans = mapInlineFormatSpansThroughChanges(
        current.spans,
        tr.changes,
        newDocLen
      );
    }

    if (
      !tr.docChanged &&
      areInlineFormatSpansEqual(current.spans, nextSpans)
    ) {
      return current;
    }

    return {
      spans: nextSpans,
      decorations: buildInlineFormatDecorations(nextSpans, newDocLen),
    };
  },
  provide: (field) =>
    EditorView.decorations.from(field, (val) => val.decorations),
});

const inlineFormatHistorySupport = invertedEffects.of((tr) => {
  for (const effect of tr.effects) {
    if (effect.is(syncExternalInlineFormatsEffect)) {
      return [];
    }
  }

  const prevSpans = tr.startState.field(inlineFormatStateField, false)?.spans;
  const nextSpans = tr.state.field(inlineFormatStateField, false)?.spans;
  if (!prevSpans || !nextSpans) return [];

  if (!areInlineFormatSpansEqual(prevSpans, nextSpans)) {
    return [restoreInlineFormatSpansEffect.of(prevSpans)];
  }
  return [];
});

export function getInlineFormatSpans(state: EditorState): InlineFormatSpan[] {
  return state.field(inlineFormatStateField, false)?.spans ?? [];
}

export function getActiveSelectionMarks(state: EditorState): {
  bold: boolean;
  italic: boolean;
  underline: boolean;
} {
  const sel = state.selection.main;
  if (sel.empty) {
    return { bold: false, italic: false, underline: false };
  }
  const text = state.doc.toString();
  const spans = getInlineFormatSpans(state);
  return {
    bold: isFormatActiveInRange(text, spans, sel.from, sel.to, 'bold'),
    italic: isFormatActiveInRange(text, spans, sel.from, sel.to, 'italic'),
    underline: isFormatActiveInRange(
      text,
      spans,
      sel.from,
      sel.to,
      'underline'
    ),
  };
}

/**
 * Toggles `bold`, `italic`, or `underline` on the current non-empty selection in `view`.
 */
export function toggleSelectionInlineFormat(
  view: EditorView,
  mark: InlineFormatMark
): boolean {
  const sel = view.state.selection.main;
  if (sel.empty) return false;

  const docText = view.state.doc.toString();
  const currentSpans = getInlineFormatSpans(view.state);
  const nextSpans = toggleFormatInRange(
    docText,
    currentSpans,
    sel.from,
    sel.to,
    mark
  );

  view.dispatch({
    effects: applyInlineFormatSpansEffect.of(nextSpans),
    userEvent: `format.${mark}`,
  });
  return true;
}

export const inlineFormatKeymap: readonly KeyBinding[] = [
  {
    key: 'Mod-b',
    run: (view) => toggleSelectionInlineFormat(view, 'bold'),
  },
  {
    key: 'Mod-i',
    run: (view) => toggleSelectionInlineFormat(view, 'italic'),
  },
  {
    key: 'Mod-u',
    run: (view) => toggleSelectionInlineFormat(view, 'underline'),
  },
];

/**
 * Slices formatting spans inside `[from, to)` into relative `[0, to - from)` coordinates
 * for in-app Copy / Cut / Paste preservation.
 */
export function sliceRelativeInlineFormats(
  spans: readonly InlineFormatSpan[],
  from: number,
  to: number
): InlineFormatSpan[] {
  if (to <= from || spans.length === 0) return [];
  const relative: InlineFormatSpan[] = [];
  for (const s of spans) {
    if (s.to <= from || s.from >= to) continue;
    const clampedFrom = Math.max(from, s.from) - from;
    const clampedTo = Math.min(to, s.to) - from;
    if (clampedTo > clampedFrom) {
      relative.push({
        ...s,
        from: clampedFrom,
        to: clampedTo,
      });
    }
  }
  return normalizeInlineFormatSpans(relative, to - from);
}

export function createInlineFormatExtension(
  initialSpans?: readonly InlineFormatSpan[]
): Extension {
  if (!initialSpans || initialSpans.length === 0) {
    return [inlineFormatStateField, inlineFormatHistorySupport];
  }

  return [
    inlineFormatStateField.init((state) => {
      const normalized = normalizeInlineFormatSpans(
        initialSpans,
        state.doc.length
      );
      return {
        spans: normalized,
        decorations: buildInlineFormatDecorations(normalized, state.doc.length),
      };
    }),
    inlineFormatHistorySupport,
  ];
}
