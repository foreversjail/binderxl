import { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

export interface SmartPunctuationEdit {
  from: number;
  to: number;
  insert: string;
}

const OPENING_CONTEXT_CHARS = new Set([
  '(',
  '[',
  '{',
  '<',
  '“',
  '‘',
  '「',
  '『',
  '〈',
  '《',
  '【',
]);

/**
 * Determines whether a quote inserted after `prevChar` should be an opening quote.
 * Rule (direction/4.md):
 * - Start of document/line (`prevChar === ''` or `prevChar === '\n'`) or whitespace (`\s`) -> Opening quote
 * - Opening bracket context -> Opening quote
 * - After any character -> Closing quote
 */
export function isOpeningQuoteContext(prevChar: string): boolean {
  if (!prevChar || prevChar === '\n' || prevChar === '\r') {
    return true;
  }
  if (/\s/.test(prevChar)) {
    return true;
  }
  if (OPENING_CONTEXT_CHARS.has(prevChar)) {
    return true;
  }
  return false;
}

/**
 * Pure computation for real-time Smart Punctuation conversion:
 * 1. `...` -> `…` (U+2026)
 * 2. `--`  -> `―` (U+2015)
 * 3. `"`   -> `“` (U+201C) or `”` (U+201D)
 * 4. `'`   -> `‘` (U+2018) or `’` (U+2019)
 */
export function computeSmartPunctuationEdit(
  docText: string,
  from: number,
  to: number,
  insertedText: string
): SmartPunctuationEdit | null {
  if (!insertedText) return null;

  // Single-character real-time typing
  if (insertedText === '.') {
    const prevTwo = from >= 2 ? docText.slice(from - 2, from) : '';
    if (prevTwo === '..') {
      return {
        from: from - 2,
        to,
        insert: '\u2026', // …
      };
    }
    return null;
  }

  if (insertedText === '-') {
    const prevOne = from >= 1 ? docText.slice(from - 1, from) : '';
    if (prevOne === '-') {
      return {
        from: from - 1,
        to,
        insert: '\u2015', // ―
      };
    }
    return null;
  }

  if (insertedText === '"') {
    const prevChar = from >= 1 ? docText.slice(from - 1, from) : '';
    return {
      from,
      to,
      insert: isOpeningQuoteContext(prevChar) ? '\u201C' : '\u201D',
    };
  }

  if (insertedText === "'") {
    const prevChar = from >= 1 ? docText.slice(from - 1, from) : '';
    return {
      from,
      to,
      insert: isOpeningQuoteContext(prevChar) ? '\u2018' : '\u2019',
    };
  }

  // Multi-character IME commit burst (e.g. mobile keyboard committing Hangul + quote/punctuation together)
  if (insertedText.length > 1 && /(?:\.\.\.|--|["'])/.test(insertedText)) {
    const prefixContext = from >= 1 ? docText.slice(from - 1, from) : '';
    const transformed = transformBurstSmartPunctuation(
      insertedText,
      prefixContext
    );
    if (transformed !== insertedText) {
      return {
        from,
        to,
        insert: transformed,
      };
    }
  }

  return null;
}

/**
 * Converts smart punctuation patterns within a multi-character input burst.
 */
export function transformBurstSmartPunctuation(
  text: string,
  initialPrevChar = ''
): string {
  let result = '';
  let i = 0;

  while (i < text.length) {
    if (text.startsWith('...', i)) {
      result += '\u2026';
      i += 3;
      continue;
    }
    if (text.startsWith('--', i)) {
      result += '\u2015';
      i += 2;
      continue;
    }

    const ch = text[i];
    const prev = result.length > 0 ? result[result.length - 1] : initialPrevChar;

    if (ch === '"') {
      result += isOpeningQuoteContext(prev) ? '\u201C' : '\u201D';
      i += 1;
      continue;
    }
    if (ch === "'") {
      result += isOpeningQuoteContext(prev) ? '\u2018' : '\u2019';
      i += 1;
      continue;
    }

    result += ch;
    i += 1;
  }

  return result;
}

/**
 * CodeMirror 6 extension that intercepts user typing when Smart Punctuation is enabled.
 */
export function createSmartPunctuationExtension(enabled: boolean): Extension {
  if (!enabled) return [];

  return EditorView.inputHandler.of(
    (view: EditorView, from: number, to: number, text: string) => {
      // Do not interfere while an active Hangul/CJK syllable is mid-composition
      if (view.composing && text.length === 1 && !/[.\-"']/.test(text)) {
        return false;
      }

      const docText = view.state.doc.toString();
      const edit = computeSmartPunctuationEdit(docText, from, to, text);
      if (!edit) {
        return false;
      }

      view.dispatch({
        changes: {
          from: edit.from,
          to: edit.to,
          insert: edit.insert,
        },
        selection: {
          anchor: edit.from + edit.insert.length,
        },
        userEvent: 'input.type.smartPunctuation',
      });
      return true;
    }
  );
}
