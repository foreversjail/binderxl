/**
 * Bidirectional Windows Korean RTF <-> Formatted Prose Codec for Scrivener 3 (.scriv)
 *
 * Handles:
 * - Brace-depth removal of RTF header/destination metadata ({\fonttbl...}, {\colortbl...},
 *   {\stylesheet...}, {\info...}, {\*\...}, etc.)
 * - Paragraph/line breaks (\par, \line -> \n) and tabs (\tab -> \t)
 * - Inline character formatting preservation:
 *   - Bold: \b ~ \b0 (and {\b ...}, \plain)
 *   - Italic: \i ~ \i0 (and {\i ...}, \plain)
 *   - Underline: \ul ~ \ulnone / \ul0 (and {\ul ...}, \plain)
 * - Signed 16-bit (\u-NNNN?) and unsigned (\uNNNN?) RTF Unicode escapes with \ucN fallback skipping
 * - Contiguous Windows Korean (CP949 / EUC-KR) hex byte sequences (\'xx\'yy) via TextDecoder('euc-kr')
 * - Escaped special characters (\\, \{, \}) and smart punctuation control words
 * - Scrivener 3 Windows compatible RTF wrapping with Malgun Gothic (\fcharset129, \ansicpg949)
 */

import { InlineFormatMark, InlineFormatSpan } from '../../types/scrivener';

export type { InlineFormatMark, InlineFormatSpan };

export interface DecodedRtfDocument {
  text: string;
  formats: InlineFormatSpan[];
}

const MASK_BOLD = 1;
const MASK_ITALIC = 2;
const MASK_UNDERLINE = 4;

const IGNORABLE_DESTINATIONS = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'info',
  'pict',
  'shppict',
  'nonshppict',
  'object',
  'header',
  'footer',
  'headerl',
  'headerr',
  'headerf',
  'footerl',
  'footerr',
  'footerf',
  'footnote',
  'listtable',
  'listoverridetable',
  'revtbl',
  'rsidtbl',
  'pgdsctbl',
  'mmathPr',
  'filetbl',
  'template',
  ' operator',
  'fldinst',
  'datafield',
  'themedata',
  'colorschememapping',
  'latentstyles',
  'datastore',
]);

const UNDERLINE_ON_COMMANDS = new Set([
  'ul',
  'uld',
  'uldash',
  'uldashd',
  'uldashdd',
  'uldb',
  'ulhwave',
  'ulldash',
  'ulth',
  'ulthd',
  'ulthdash',
  'ulthdashd',
  'ulthdashdd',
  'ulthldash',
  'ululdbwave',
  'ulw',
  'ulwave',
]);

/**
 * Matches Scrivener 3 internal angle-bracket RTF inline markers such as
 * `<$Scr_Ps::0>`, `<!$Scr_Ps::0>`, `<$Scr_Cs::1>`, `<!$Scr_Cs::1>`,
 * `<$Scr_H::0>`, `<$Scr_P::0>`, `<$ScrKeepWithNext>`, etc.
 */
const SCRIVENER_INLINE_TAG_PATTERN = /<!?\$Scr[^>\r\n]*>/gi;
const SCRIVENER_IMAGE_TAG_HINT = /\{!?\$SCRImage/i;

function spanToMask(span: InlineFormatSpan): number {
  return (
    (span.bold ? MASK_BOLD : 0) |
    (span.italic ? MASK_ITALIC : 0) |
    (span.underline ? MASK_UNDERLINE : 0)
  );
}

function maskToSpan(from: number, to: number, mask: number): InlineFormatSpan {
  const span: InlineFormatSpan = { from, to };
  if (mask & MASK_BOLD) span.bold = true;
  if (mask & MASK_ITALIC) span.italic = true;
  if (mask & MASK_UNDERLINE) span.underline = true;
  return span;
}

/**
 * Normalizes an array of `InlineFormatSpan` into canonical, sorted, disjoint,
 * adjacent-merged runs clamped to `[0, textLength]`.
 */
export function normalizeInlineFormatSpans(
  spans: readonly InlineFormatSpan[] | undefined | null,
  textLength?: number
): InlineFormatSpan[] {
  if (!spans || spans.length === 0) return [];
  if (textLength !== undefined && textLength <= 0) return [];

  const maxLen =
    textLength !== undefined && Number.isFinite(textLength)
      ? Math.max(0, Math.floor(textLength))
      : Number.POSITIVE_INFINITY;

  const valid: Array<{ from: number; to: number; mask: number }> = [];
  const boundarySet = new Set<number>();

  for (const raw of spans) {
    const mask = spanToMask(raw);
    if (mask === 0) continue;
    const from = Math.max(0, Math.min(Math.floor(raw.from), maxLen));
    const to = Math.max(0, Math.min(Math.floor(raw.to), maxLen));
    if (to <= from) continue;
    valid.push({ from, to, mask });
    boundarySet.add(from);
    boundarySet.add(to);
  }

  if (valid.length === 0) return [];

  const points = Array.from(boundarySet).sort((a, b) => a - b);
  const merged: Array<{ from: number; to: number; mask: number }> = [];

  for (let idx = 0; idx < points.length - 1; idx += 1) {
    const segFrom = points[idx];
    const segTo = points[idx + 1];
    if (segTo <= segFrom) continue;

    let combinedMask = 0;
    for (let j = 0; j < valid.length; j += 1) {
      const item = valid[j];
      if (item.from <= segFrom && item.to >= segTo) {
        combinedMask |= item.mask;
      }
    }

    if (combinedMask === 0) continue;

    const prev = merged[merged.length - 1];
    if (prev && prev.to === segFrom && prev.mask === combinedMask) {
      prev.to = segTo;
    } else {
      merged.push({ from: segFrom, to: segTo, mask: combinedMask });
    }
  }

  return merged.map((m) => maskToSpan(m.from, m.to, m.mask));
}

export function areInlineFormatSpansEqual(
  a?: readonly InlineFormatSpan[] | null,
  b?: readonly InlineFormatSpan[] | null
): boolean {
  const lenA = a?.length ?? 0;
  const lenB = b?.length ?? 0;
  if (lenA === 0 && lenB === 0) return true;
  if (!a || !b || lenA !== lenB) return false;

  for (let i = 0; i < lenA; i += 1) {
    const sa = a[i];
    const sb = b[i];
    if (
      sa.from !== sb.from ||
      sa.to !== sb.to ||
      Boolean(sa.bold) !== Boolean(sb.bold) ||
      Boolean(sa.italic) !== Boolean(sb.italic) ||
      Boolean(sa.underline) !== Boolean(sb.underline)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Returns true if `mark` is active across all non-newline characters in `[from, to)`
 * (or all characters if the selection consists solely of line breaks).
 */
export function isFormatActiveInRange(
  text: string,
  spans: readonly InlineFormatSpan[] | undefined | null,
  from: number,
  to: number,
  mark: InlineFormatMark
): boolean {
  const safeFrom = Math.max(0, Math.min(from, text.length));
  const safeTo = Math.max(safeFrom, Math.min(to, text.length));
  if (safeTo <= safeFrom) return false;

  const normalized = normalizeInlineFormatSpans(spans, text.length);
  if (normalized.length === 0) return false;

  const bit =
    mark === 'bold'
      ? MASK_BOLD
      : mark === 'italic'
        ? MASK_ITALIC
        : MASK_UNDERLINE;

  let hasNonNewline = false;
  for (let i = safeFrom; i < safeTo; i += 1) {
    const ch = text[i];
    if (ch !== '\n' && ch !== '\r') {
      hasNonNewline = true;
      break;
    }
  }

  let spanIdx = 0;
  for (let pos = safeFrom; pos < safeTo; pos += 1) {
    if (hasNonNewline && (text[pos] === '\n' || text[pos] === '\r')) {
      continue;
    }
    while (spanIdx < normalized.length && normalized[spanIdx].to <= pos) {
      spanIdx += 1;
    }
    const active = normalized[spanIdx];
    if (!active || active.from > pos || (spanToMask(active) & bit) === 0) {
      return false;
    }
  }

  return true;
}

/**
 * Toggles `mark` (`bold` | `italic` | `underline`) over `[from, to)` and returns
 * canonical normalized `InlineFormatSpan[]`.
 */
export function toggleFormatInRange(
  text: string,
  spans: readonly InlineFormatSpan[] | undefined | null,
  from: number,
  to: number,
  mark: InlineFormatMark
): InlineFormatSpan[] {
  const safeFrom = Math.max(0, Math.min(from, text.length));
  const safeTo = Math.max(safeFrom, Math.min(to, text.length));
  const current = normalizeInlineFormatSpans(spans, text.length);
  if (safeTo <= safeFrom) return current;

  const shouldEnable = !isFormatActiveInRange(
    text,
    current,
    safeFrom,
    safeTo,
    mark
  );

  if (shouldEnable) {
    return normalizeInlineFormatSpans(
      [...current, { from: safeFrom, to: safeTo, [mark]: true }],
      text.length
    );
  }

  const next: InlineFormatSpan[] = [];
  for (const s of current) {
    if (s.to <= safeFrom || s.from >= safeTo) {
      next.push(s);
      continue;
    }
    if (s.from < safeFrom) {
      next.push({ ...s, to: safeFrom });
    }
    const midFrom = Math.max(s.from, safeFrom);
    const midTo = Math.min(s.to, safeTo);
    if (midTo > midFrom) {
      const stripped: InlineFormatSpan = {
        from: midFrom,
        to: midTo,
        ...(s.bold && mark !== 'bold' ? { bold: true } : {}),
        ...(s.italic && mark !== 'italic' ? { italic: true } : {}),
        ...(s.underline && mark !== 'underline' ? { underline: true } : {}),
      };
      if (stripped.bold || stripped.italic || stripped.underline) {
        next.push(stripped);
      }
    }
    if (s.to > safeTo) {
      next.push({ ...s, from: safeTo });
    }
  }

  return normalizeInlineFormatSpans(next, text.length);
}

/**
 * Strips Scrivener 3 brace-delimited RTF markers such as
 * `{$SCRImageLink[w:480;h:853]=$PROJECT://83DB6764-325B-4D93-8B60-EC6F14B0D656.png}`,
 * `{$SCRLink...}`, `{!$SCRLink}`, etc., handling nested braces on the same line
 * while leaving normal user braces (e.g. `{중괄호}`, `{UUID}`) intact.
 */
function stripBraceScrivenerTags(text: string): string {
  let result = '';
  let i = 0;
  const len = text.length;

  while (i < len) {
    if (text[i] === '{') {
      const afterBrace = text[i + 1] === '!' ? i + 2 : i + 1;
      if (
        text[afterBrace] === '$' &&
        text.slice(afterBrace + 1, afterBrace + 4).toLowerCase() === 'scr'
      ) {
        let depth = 1;
        let j = i + 1;
        while (j < len && text[j] !== '\r' && text[j] !== '\n' && depth > 0) {
          if (text[j] === '{') depth += 1;
          else if (text[j] === '}') depth -= 1;
          j += 1;
        }
        if (depth === 0) {
          i = j;
          continue;
        }
      }
    }
    result += text[i];
    i += 1;
  }

  return result;
}

function stripInlineAndBraceScrivenerTagsWithMask(
  text: string,
  mask: number[]
): { text: string; mask: number[] } {
  // 1. Strip angle-bracket Scrivener tags (`<$Scr...>`, `<!$Scr...>`)
  let step1Text = '';
  const step1Mask: number[] = [];
  let cursor = 0;
  const re = new RegExp(SCRIVENER_INLINE_TAG_PATTERN.source, 'gi');
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (start > cursor) {
      step1Text += text.slice(cursor, start);
      for (let k = cursor; k < start; k += 1) {
        step1Mask.push(mask[k]);
      }
    }
    cursor = end;
  }
  if (cursor < text.length) {
    step1Text += text.slice(cursor);
    for (let k = cursor; k < text.length; k += 1) {
      step1Mask.push(mask[k]);
    }
  }

  // 2. Strip brace-delimited Scrivener tags (`{$SCR...}`, `{!$SCR...}`)
  let step2Text = '';
  const step2Mask: number[] = [];
  let i = 0;
  const len = step1Text.length;

  while (i < len) {
    if (step1Text[i] === '{') {
      const afterBrace = step1Text[i + 1] === '!' ? i + 2 : i + 1;
      if (
        step1Text[afterBrace] === '$' &&
        step1Text.slice(afterBrace + 1, afterBrace + 4).toLowerCase() === 'scr'
      ) {
        let depth = 1;
        let j = i + 1;
        while (
          j < len &&
          step1Text[j] !== '\r' &&
          step1Text[j] !== '\n' &&
          depth > 0
        ) {
          if (step1Text[j] === '{') depth += 1;
          else if (step1Text[j] === '}') depth -= 1;
          j += 1;
        }
        if (depth === 0) {
          i = j;
          continue;
        }
      }
    }
    step2Text += step1Text[i];
    step2Mask.push(step1Mask[i]);
    i += 1;
  }

  return { text: step2Text, mask: step2Mask };
}

function stripScrivenerInlineTagsPreservingMask(
  text: string,
  mask: number[]
): { text: string; mask: number[] } {
  if (!text || !/\$scr/i.test(text)) {
    return { text, mask };
  }

  if (SCRIVENER_IMAGE_TAG_HINT.test(text)) {
    const cleanedLines: Array<{
      text: string;
      mask: number[];
      trailingNewlineMask: number;
    }> = [];

    let lineStart = 0;
    while (lineStart <= text.length) {
      const nlIdx = text.indexOf('\n', lineStart);
      const lineEnd = nlIdx === -1 ? text.length : nlIdx;
      const lineStr = text.slice(lineStart, lineEnd);
      const lineMask = mask.slice(lineStart, lineEnd);
      const nlMask = nlIdx === -1 ? 0 : mask[nlIdx];

      const hadImageTag = SCRIVENER_IMAGE_TAG_HINT.test(lineStr);
      const stripped = stripInlineAndBraceScrivenerTagsWithMask(
        lineStr,
        lineMask
      );

      if (!(hadImageTag && stripped.text.trim() === '')) {
        cleanedLines.push({
          text: stripped.text,
          mask: stripped.mask,
          trailingNewlineMask: nlMask,
        });
      }

      if (nlIdx === -1) break;
      lineStart = nlIdx + 1;
    }

    let finalText = '';
    const finalMask: number[] = [];
    for (let idx = 0; idx < cleanedLines.length; idx += 1) {
      if (idx > 0) {
        finalText += '\n';
        finalMask.push(cleanedLines[idx - 1].trailingNewlineMask);
      }
      finalText += cleanedLines[idx].text;
      for (let k = 0; k < cleanedLines[idx].mask.length; k += 1) {
        finalMask.push(cleanedLines[idx].mask[k]);
      }
    }

    return { text: finalText, mask: finalMask };
  }

  return stripInlineAndBraceScrivenerTagsWithMask(text, mask);
}

export function stripScrivenerInlineTags(text: string): string {
  if (!text || !/\$scr/i.test(text)) return text;

  if (SCRIVENER_IMAGE_TAG_HINT.test(text)) {
    const lines = text.split('\n');
    const cleanedLines: string[] = [];
    for (const line of lines) {
      const hadImageTag = SCRIVENER_IMAGE_TAG_HINT.test(line);
      const stripped = stripBraceScrivenerTags(
        line.replace(SCRIVENER_INLINE_TAG_PATTERN, '')
      );
      if (hadImageTag && stripped.trim() === '') {
        continue;
      }
      cleanedLines.push(stripped);
    }
    return cleanedLines.join('\n');
  }

  return stripBraceScrivenerTags(text.replace(SCRIVENER_INLINE_TAG_PATTERN, ''));
}

const SPECIAL_TEXT_COMMANDS: Record<string, string> = {
  lquote: '\u2018',
  rquote: '\u2019',
  ldblquote: '\u201C',
  rdblquote: '\u201D',
  endash: '\u2013',
  emdash: '\u2014',
  bullet: '\u2022',
};

interface RtfGroupState {
  ucCount: number;
  skip: boolean;
  isGroupStart: boolean;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

function isHexDigit(code: number): boolean {
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 70) || // A-F
    (code >= 97 && code <= 102) // a-f
  );
}

function isAsciiAlpha(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isAsciiDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function buildSpansFromMask(mask: readonly number[]): InlineFormatSpan[] {
  const spans: InlineFormatSpan[] = [];
  const len = mask.length;
  let i = 0;

  while (i < len) {
    const m = mask[i];
    if (m === 0) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < len && mask[i] === m) {
      i += 1;
    }
    spans.push(maskToSpan(start, i, m));
  }

  return spans;
}

/**
 * Decodes Windows Scrivener 3 RTF content into clean plain text AND inline formatting spans
 * (`bold`: `\b ~ \b0`, `italic`: `\i ~ \i0`, `underline`: `\ul ~ \ulnone`) without Korean mojibake.
 */
export function decodeRtf(rtf: string): DecodedRtfDocument {
  if (!rtf) return { text: '', formats: [] };

  const trimmedStart = rtf.trimStart();
  if (!trimmedStart.startsWith('{\\rtf')) {
    // Graceful fallback if plain text was already stored
    return {
      text: stripScrivenerInlineTags(
        rtf.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      ),
      formats: [],
    };
  }

  let eucKrDecoder: TextDecoder;
  try {
    eucKrDecoder = new TextDecoder('euc-kr');
  } catch {
    eucKrDecoder = new TextDecoder('utf-8');
  }

  const outputChunks: string[] = [];
  const outputMasks: number[] = [];
  let hasAnyFormat = false;
  const pendingBytes: number[] = [];

  const stack: RtfGroupState[] = [
    {
      ucCount: 1,
      skip: false,
      isGroupStart: false,
      bold: false,
      italic: false,
      underline: false,
    },
  ];

  const emitChunk = (str: string) => {
    if (!str) return;
    const top = stack[stack.length - 1];
    const m =
      (top.bold ? MASK_BOLD : 0) |
      (top.italic ? MASK_ITALIC : 0) |
      (top.underline ? MASK_UNDERLINE : 0);
    if (m !== 0) {
      hasAnyFormat = true;
    }
    outputChunks.push(str);
    for (let k = 0; k < str.length; k += 1) {
      outputMasks.push(m);
    }
  };

  const flushBytes = () => {
    if (pendingBytes.length === 0) return;
    const bytes = new Uint8Array(pendingBytes);
    pendingBytes.length = 0;
    emitChunk(eucKrDecoder.decode(bytes));
  };

  const len = rtf.length;
  let i = 0;

  while (i < len) {
    const current = stack[stack.length - 1];
    const ch = rtf[i];

    // Raw CR/LF in RTF source are formatting line wraps, not paragraph breaks
    if (ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }

    if (ch === '{') {
      flushBytes();
      stack.push({
        ucCount: current.ucCount,
        skip: current.skip,
        isGroupStart: true,
        bold: current.bold,
        italic: current.italic,
        underline: current.underline,
      });
      i += 1;
      continue;
    }

    if (ch === '}') {
      flushBytes();
      if (stack.length > 1) {
        stack.pop();
      }
      i += 1;
      continue;
    }

    if (ch === '\\') {
      i += 1;
      if (i >= len) break;

      const next = rtf[i];

      // Ignorable destination marker: {\*\...}
      if (next === '*') {
        if (current.isGroupStart) {
          current.skip = true;
        }
        current.isGroupStart = false;
        i += 1;
        continue;
      }

      // Hex-encoded ANSI/CP949 byte: \'xx
      if (
        next === "'" &&
        i + 2 < len &&
        isHexDigit(rtf.charCodeAt(i + 1)) &&
        isHexDigit(rtf.charCodeAt(i + 2))
      ) {
        current.isGroupStart = false;
        const hexStr = rtf.slice(i + 1, i + 3);
        if (!current.skip) {
          pendingBytes.push(parseInt(hexStr, 16));
        }
        i += 3;
        continue;
      }

      // Escaped literal characters & RTF control symbols
      if (!isAsciiAlpha(rtf.charCodeAt(i))) {
        current.isGroupStart = false;
        if (!current.skip) {
          if (next === '\\' || next === '{' || next === '}') {
            flushBytes();
            emitChunk(next);
          } else if (next === '\r' || next === '\n') {
            flushBytes();
            emitChunk('\n');
            if (next === '\r' && rtf[i + 1] === '\n') {
              i += 1;
            }
          } else if (next === '~') {
            flushBytes();
            emitChunk(' ');
          } else if (next === '_') {
            flushBytes();
            emitChunk('-');
          }
          // \- (optional hyphen) and other non-alpha symbols are ignored
        }
        i += 1;
        continue;
      }

      // Parse alphabetical RTF control word: \[a-zA-Z]+(-?\d+)?[ ]?
      const wordStart = i;
      while (i < len && isAsciiAlpha(rtf.charCodeAt(i))) {
        i += 1;
      }
      const word = rtf.slice(wordStart, i);

      // Optional numeric parameter (may be negative, e.g. \u-21504)
      let hasParam = false;
      let paramSign = 1;
      let paramValue = 0;

      if (i < len && rtf[i] === '-') {
        paramSign = -1;
        i += 1;
      }
      const digitStart = i;
      while (i < len && isAsciiDigit(rtf.charCodeAt(i))) {
        paramValue = paramValue * 10 + (rtf.charCodeAt(i) - 48);
        i += 1;
      }
      if (i > digitStart) {
        hasParam = true;
        paramValue *= paramSign;
      } else if (paramSign === -1) {
        // Lone hyphen was not followed by digits; step back so it isn't swallowed
        i -= 1;
      }

      // Consume optional single space delimiter after control word
      if (i < len && rtf[i] === ' ') {
        i += 1;
      }

      // Mark entire brace group as skipped if opened with a header/metadata destination
      if (current.isGroupStart && IGNORABLE_DESTINATIONS.has(word)) {
        current.skip = true;
      }
      current.isGroupStart = false;

      if (current.skip) {
        continue;
      }

      if (word === 'plain') {
        flushBytes();
        current.bold = false;
        current.italic = false;
        current.underline = false;
      } else if (word === 'b') {
        flushBytes();
        current.bold = !hasParam || paramValue !== 0;
      } else if (word === 'i') {
        flushBytes();
        current.italic = !hasParam || paramValue !== 0;
      } else if (word === 'ulnone') {
        flushBytes();
        current.underline = false;
      } else if (UNDERLINE_ON_COMMANDS.has(word)) {
        flushBytes();
        current.underline = !hasParam || paramValue !== 0;
      } else if (word === 'par' || word === 'line') {
        flushBytes();
        emitChunk('\n');
      } else if (word === 'tab') {
        flushBytes();
        emitChunk('\t');
      } else if (word === 'uc' && hasParam && paramValue >= 0) {
        current.ucCount = paramValue;
      } else if (word === 'u' && hasParam) {
        flushBytes();
        const codePoint = paramValue < 0 ? paramValue + 65536 : paramValue;
        if (codePoint >= 0 && codePoint <= 0x10ffff) {
          emitChunk(String.fromCodePoint(codePoint));
        }

        // Skip ucCount fallback replacement characters/bytes (? or \'xx)
        let toSkip = current.ucCount;
        while (toSkip > 0 && i < len) {
          if (rtf[i] === '\r' || rtf[i] === '\n') {
            i += 1;
            continue;
          }
          // Do not swallow structural braces
          if (rtf[i] === '{' || rtf[i] === '}') {
            break;
          }
          if (rtf[i] === '\\') {
            if (
              rtf[i + 1] === "'" &&
              i + 3 < len &&
              isHexDigit(rtf.charCodeAt(i + 2)) &&
              isHexDigit(rtf.charCodeAt(i + 3))
            ) {
              i += 4;
              toSkip -= 1;
              continue;
            }
            if (
              rtf[i + 1] === '\\' ||
              rtf[i + 1] === '{' ||
              rtf[i + 1] === '}'
            ) {
              i += 2;
              toSkip -= 1;
              continue;
            }
            // Another control word (\u..., \par, etc.) started without fallback char
            break;
          }
          i += 1;
          toSkip -= 1;
        }
      } else if (word in SPECIAL_TEXT_COMMANDS) {
        flushBytes();
        emitChunk(SPECIAL_TEXT_COMMANDS[word]);
      }

      continue;
    }

    // Plain literal character inside RTF body
    current.isGroupStart = false;
    if (!current.skip) {
      flushBytes();
      emitChunk(ch);
    }
    i += 1;
  }

  flushBytes();
  const rawJoined = outputChunks.join('');

  if (!hasAnyFormat) {
    return {
      text: stripScrivenerInlineTags(rawJoined),
      formats: [],
    };
  }

  const cleaned = stripScrivenerInlineTagsPreservingMask(
    rawJoined,
    outputMasks
  );
  return {
    text: cleaned.text,
    formats: buildSpansFromMask(cleaned.mask),
  };
}

/**
 * Decodes Windows Scrivener 3 RTF content into clean plain text without Korean mojibake.
 */
export function decodeRtfToPlainText(rtf: string): string {
  return decodeRtf(rtf).text;
}

/**
 * Encodes plain text (and optional bold / italic / underline inline spans)
 * into a valid Windows Scrivener 3 compatible RTF string.
 *
 * Format:
 * {\rtf1\ansi\ansicpg949\uc1\deff0{\fonttbl{\f0\fnil\fcharset129 Malgun Gothic;}}\f0\fs24 ...}
 */
export function encodePlainTextToRtf(
  plainText: string,
  formats?: readonly InlineFormatSpan[] | null
): string {
  const normalizedSpans =
    formats && formats.length > 0
      ? normalizeInlineFormatSpans(formats, plainText.length)
      : [];

  const encodedParts: string[] = [];
  let spanIdx = 0;
  let curBold = false;
  let curItalic = false;
  let curUnderline = false;

  const syncStyleState = (
    wantBold: boolean,
    wantItalic: boolean,
    wantUnderline: boolean
  ) => {
    if (curUnderline && !wantUnderline) {
      encodedParts.push('\\ulnone ');
      curUnderline = false;
    }
    if (curItalic && !wantItalic) {
      encodedParts.push('\\i0 ');
      curItalic = false;
    }
    if (curBold && !wantBold) {
      encodedParts.push('\\b0 ');
      curBold = false;
    }
    if (!curBold && wantBold) {
      encodedParts.push('\\b ');
      curBold = true;
    }
    if (!curItalic && wantItalic) {
      encodedParts.push('\\i ');
      curItalic = true;
    }
    if (!curUnderline && wantUnderline) {
      encodedParts.push('\\ul ');
      curUnderline = true;
    }
  };

  const len = plainText.length;
  let i = 0;

  while (i < len) {
    if (normalizedSpans.length > 0) {
      while (
        spanIdx < normalizedSpans.length &&
        normalizedSpans[spanIdx].to <= i
      ) {
        spanIdx += 1;
      }
      const active =
        spanIdx < normalizedSpans.length &&
        normalizedSpans[spanIdx].from <= i &&
        i < normalizedSpans[spanIdx].to
          ? normalizedSpans[spanIdx]
          : null;
      syncStyleState(
        Boolean(active?.bold),
        Boolean(active?.italic),
        Boolean(active?.underline)
      );
    }

    const firstUnit = plainText[i];
    if (firstUnit === '\r') {
      encodedParts.push('\\par ');
      i += plainText[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    if (firstUnit === '\n') {
      encodedParts.push('\\par ');
      i += 1;
      continue;
    }
    if (firstUnit === '\\') {
      encodedParts.push('\\\\');
      i += 1;
      continue;
    }
    if (firstUnit === '{') {
      encodedParts.push('\\{');
      i += 1;
      continue;
    }
    if (firstUnit === '}') {
      encodedParts.push('\\}');
      i += 1;
      continue;
    }
    if (firstUnit === '\t') {
      encodedParts.push('\\tab ');
      i += 1;
      continue;
    }

    const codePoint = plainText.codePointAt(i) ?? 0;
    if (codePoint <= 0x7f) {
      encodedParts.push(firstUnit);
      i += 1;
    } else if (codePoint <= 0xffff) {
      encodedParts.push(`\\u${codePoint}?`);
      i += 1;
    } else {
      // Supplementary plane character (e.g. Emoji): encode UTF-16 surrogate pair
      const offset = codePoint - 0x10000;
      const highSurrogate = 0xd800 + (offset >> 10);
      const lowSurrogate = 0xdc00 + (offset & 0x3ff);
      encodedParts.push(`\\u${highSurrogate}?\\u${lowSurrogate}?`);
      i += 2;
    }
  }

  syncStyleState(false, false, false);

  return `{\\rtf1\\ansi\\ansicpg949\\uc1\\deff0{\\fonttbl{\\f0\\fnil\\fcharset129 Malgun Gothic;}}\\f0\\fs24 ${encodedParts.join('')}}`;
}
