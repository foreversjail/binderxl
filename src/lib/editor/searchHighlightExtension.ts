import {
  Extension,
  RangeSetBuilder,
  StateEffect,
  StateField,
} from '@codemirror/state';
import { Decoration, DecorationSet, EditorView } from '@codemirror/view';

export interface TextMatchRange {
  from: number;
  to: number;
}

export interface SearchHighlightState {
  query: string;
  caseSensitive: boolean;
  activeIndex: number;
}

export const EMPTY_SEARCH_HIGHLIGHT: SearchHighlightState = {
  query: '',
  caseSensitive: false,
  activeIndex: 0,
};

/**
 * Finds all non-overlapping literal occurrences of `query` inside `docText`.
 */
export function findTextMatches(
  docText: string,
  query: string,
  caseSensitive = false
): TextMatchRange[] {
  if (!query || !docText || query.length > docText.length) {
    return [];
  }

  const hay = caseSensitive ? docText : docText.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const matches: TextMatchRange[] = [];
  let pos = 0;

  while (pos <= hay.length - needle.length) {
    const idx = hay.indexOf(needle, pos);
    if (idx === -1) break;
    matches.push({ from: idx, to: idx + query.length });
    pos = idx + Math.max(1, query.length);
  }

  return matches;
}

const searchMatchDecoration = Decoration.mark({
  class: 'cm-search-match',
});

const activeSearchMatchDecoration = Decoration.mark({
  class: 'cm-search-match cm-search-match-active',
});

function buildSearchDecorations(
  docText: string,
  spec: SearchHighlightState
): DecorationSet {
  if (!spec.query) {
    return Decoration.none;
  }

  const matches = findTextMatches(docText, spec.query, spec.caseSensitive);
  if (matches.length === 0) {
    return Decoration.none;
  }

  const clampedActive =
    ((spec.activeIndex % matches.length) + matches.length) % matches.length;
  const builder = new RangeSetBuilder<Decoration>();

  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    builder.add(
      m.from,
      m.to,
      i === clampedActive ? activeSearchMatchDecoration : searchMatchDecoration
    );
  }

  return builder.finish();
}

export const setSearchHighlightEffect =
  StateEffect.define<SearchHighlightState>();

/**
 * CodeMirror 6 extension that highlights all in-document Find matches and emphasizes
 * the currently selected match index.
 */
export function createSearchHighlightExtension(): Extension {
  return StateField.define<{
    spec: SearchHighlightState;
    decorations: DecorationSet;
  }>({
    create() {
      return {
        spec: EMPTY_SEARCH_HIGHLIGHT,
        decorations: Decoration.none,
      };
    },
    update(current, tr) {
      let nextSpec = current.spec;
      let specChanged = false;

      for (const effect of tr.effects) {
        if (effect.is(setSearchHighlightEffect)) {
          nextSpec = effect.value;
          specChanged = true;
        }
      }

      if (!specChanged && !tr.docChanged) {
        return current;
      }

      if (!nextSpec.query) {
        return {
          spec: nextSpec,
          decorations: Decoration.none,
        };
      }

      return {
        spec: nextSpec,
        decorations: buildSearchDecorations(tr.state.doc.toString(), nextSpec),
      };
    },
    provide: (field) => EditorView.decorations.from(field, (val) => val.decorations),
  });
}
