/**
 * Bidirectional Windows Korean RTF <-> Plain Text Codec for Scrivener 3 (.scriv)
 *
 * Handles:
 * - Brace-depth removal of RTF header/destination metadata ({\fonttbl...}, {\colortbl...},
 *   {\stylesheet...}, {\info...}, {\*\...}, etc.)
 * - Paragraph/line breaks (\par, \line -> \n) and tabs (\tab -> \t)
 * - Signed 16-bit (\u-NNNN?) and unsigned (\uNNNN?) RTF Unicode escapes with \ucN fallback skipping
 * - Contiguous Windows Korean (CP949 / EUC-KR) hex byte sequences (\'xx\'yy) via TextDecoder('euc-kr')
 * - Escaped special characters (\\, \{, \}) and smart punctuation control words
 * - Scrivener 3 Windows compatible RTF wrapping with Malgun Gothic (\fcharset129, \ansicpg949)
 */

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

/**
 * Matches Scrivener 3 internal angle-bracket RTF inline markers such as
 * `<$Scr_Ps::0>`, `<!$Scr_Ps::0>`, `<$Scr_Cs::1>`, `<!$Scr_Cs::1>`,
 * `<$Scr_H::0>`, `<$Scr_P::0>`, `<$ScrKeepWithNext>`, etc.
 */
const SCRIVENER_INLINE_TAG_PATTERN = /<!?\$Scr[^>\r\n]*>/gi;
const SCRIVENER_IMAGE_TAG_HINT = /\{!?\$SCRImage/i;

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

/**
 * Decodes Windows Scrivener 3 RTF content into clean plain text without Korean mojibake.
 */
export function decodeRtfToPlainText(rtf: string): string {
  if (!rtf) return '';

  const trimmedStart = rtf.trimStart();
  if (!trimmedStart.startsWith('{\\rtf')) {
    // Graceful fallback if plain text was already stored
    return stripScrivenerInlineTags(
      rtf.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    );
  }

  let eucKrDecoder: TextDecoder;
  try {
    eucKrDecoder = new TextDecoder('euc-kr');
  } catch {
    eucKrDecoder = new TextDecoder('utf-8');
  }

  const output: string[] = [];
  const pendingBytes: number[] = [];

  const flushBytes = () => {
    if (pendingBytes.length === 0) return;
    const bytes = new Uint8Array(pendingBytes);
    pendingBytes.length = 0;
    output.push(eucKrDecoder.decode(bytes));
  };

  const stack: RtfGroupState[] = [
    { ucCount: 1, skip: false, isGroupStart: false },
  ];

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
            output.push(next);
          } else if (next === '\r' || next === '\n') {
            flushBytes();
            output.push('\n');
            if (next === '\r' && rtf[i + 1] === '\n') {
              i += 1;
            }
          } else if (next === '~') {
            flushBytes();
            output.push(' ');
          } else if (next === '_') {
            flushBytes();
            output.push('-');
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

      if (word === 'par' || word === 'line') {
        flushBytes();
        output.push('\n');
      } else if (word === 'tab') {
        flushBytes();
        output.push('\t');
      } else if (word === 'uc' && hasParam && paramValue >= 0) {
        current.ucCount = paramValue;
      } else if (word === 'u' && hasParam) {
        flushBytes();
        const codePoint = paramValue < 0 ? paramValue + 65536 : paramValue;
        if (codePoint >= 0 && codePoint <= 0x10ffff) {
          output.push(String.fromCodePoint(codePoint));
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
        output.push(SPECIAL_TEXT_COMMANDS[word]);
      }

      continue;
    }

    // Plain literal character inside RTF body
    current.isGroupStart = false;
    if (!current.skip) {
      flushBytes();
      output.push(ch);
    }
    i += 1;
  }

  flushBytes();
  return stripScrivenerInlineTags(output.join(''));
}

/**
 * Encodes plain text into a valid Windows Scrivener 3 compatible RTF string.
 *
 * Format:
 * {\rtf1\ansi\ansicpg949\uc1\deff0{\fonttbl{\f0\fnil\fcharset129 Malgun Gothic;}}\f0\fs24 ...}
 */
export function encodePlainTextToRtf(plainText: string): string {
  const normalized = plainText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const encodedParts: string[] = [];

  for (const ch of normalized) {
    if (ch === '\\') {
      encodedParts.push('\\\\');
    } else if (ch === '{') {
      encodedParts.push('\\{');
    } else if (ch === '}') {
      encodedParts.push('\\}');
    } else if (ch === '\n') {
      encodedParts.push('\\par ');
    } else if (ch === '\t') {
      encodedParts.push('\\tab ');
    } else {
      const codePoint = ch.codePointAt(0) ?? 0;
      if (codePoint <= 0x7f) {
        encodedParts.push(ch);
      } else if (codePoint <= 0xffff) {
        encodedParts.push(`\\u${codePoint}?`);
      } else {
        // Supplementary plane character (e.g. Emoji): encode UTF-16 surrogate pair
        const offset = codePoint - 0x10000;
        const highSurrogate = 0xd800 + (offset >> 10);
        const lowSurrogate = 0xdc00 + (offset & 0x3ff);
        encodedParts.push(`\\u${highSurrogate}?\\u${lowSurrogate}?`);
      }
    }
  }

  return `{\\rtf1\\ansi\\ansicpg949\\uc1\\deff0{\\fonttbl{\\f0\\fnil\\fcharset129 Malgun Gothic;}}\\f0\\fs24 ${encodedParts.join('')}}`;
}
