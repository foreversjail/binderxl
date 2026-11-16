import { AppLocale, CustomFontMeta, FontOption } from '../types/scrivener';
import {
  deleteCustomFontFromDb,
  loadAllCustomFontsFromDb,
  saveCustomFontToDb,
  StoredCustomFontRecord,
} from './db';
import { generateCsprngToken } from './security/credentialVault';

/** Maximum permitted custom font file size (30 MiB) to prevent WebView/IndexedDB OOM DoS. */
export const MAX_CUSTOM_FONT_FILE_BYTES = 30 * 1024 * 1024;

/**
 * Validates that a binary buffer begins with a known TrueType / OpenType / TrueType Collection sfnt signature:
 * - `0x00 0x01 0x00 0x00` (TrueType)
 * - `0x4F 0x54 0x54 0x4F` (`OTTO` — OpenType CFF)
 * - `0x74 0x72 0x75 0x65` (`true` — Apple TrueType)
 * - `0x74 0x79 0x70 0x31` (`typ1` — PostScript Type 1 sfnt)
 * - `0x74 0x74 0x63 0x66` (`ttcf` — TrueType Collection)
 */
export function isValidFontMagicBytes(buffer: ArrayBuffer): boolean {
  if (!buffer || buffer.byteLength < 4) {
    return false;
  }
  const b = new Uint8Array(buffer, 0, 4);
  if (b[0] === 0x00 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) {
    return true;
  }
  if (b[0] === 0x4f && b[1] === 0x54 && b[2] === 0x54 && b[3] === 0x4f) {
    return true;
  }
  if (b[0] === 0x74 && b[1] === 0x72 && b[2] === 0x75 && b[3] === 0x65) {
    return true;
  }
  if (b[0] === 0x74 && b[1] === 0x79 && b[2] === 0x70 && b[3] === 0x31) {
    return true;
  }
  if (b[0] === 0x74 && b[1] === 0x74 && b[2] === 0x63 && b[3] === 0x66) {
    return true;
  }
  return false;
}

/**
 * 7 Built-in Korean Writing Fonts (Default set shown when UI language is Korean)
 */
export const BUILTIN_FONTS: FontOption[] = [
  {
    id: 'pretendard',
    name: '프리텐다드 (Pretendard)',
    cssFamily:
      '"Pretendard", -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
    category: 'sans',
  },
  {
    id: 'ridibatang',
    name: '리디바탕 (RIDIBatang)',
    cssFamily:
      '"RIDIBatang", "Batang", "AppleMyungjo", Georgia, serif',
    category: 'serif',
  },
  {
    id: 'nanum-myeongjo',
    name: '나눔명조 (Nanum Myeongjo)',
    cssFamily:
      '"Nanum Myeongjo", "Nanum Myeongjo Local", "Batang", Georgia, serif',
    category: 'serif',
  },
  {
    id: 'noto-sans-kr',
    name: 'Noto Sans KR',
    cssFamily:
      '"Noto Sans KR", -apple-system, BlinkMacSystemFont, "Malgun Gothic", sans-serif',
    category: 'sans',
  },
  {
    id: 'noto-serif-kr',
    name: 'Noto Serif KR',
    cssFamily: '"Noto Serif KR", "Batang", Georgia, serif',
    category: 'serif',
  },
  {
    id: 'source-han-sans-kr',
    name: '본고딕 (Source Han Sans KR)',
    cssFamily:
      '"Source Han Sans KR", "Noto Sans KR", "Malgun Gothic", sans-serif',
    category: 'sans',
  },
  {
    id: 'source-han-serif-kr',
    name: '본명조 (Source Han Serif KR)',
    cssFamily:
      '"Source Han Serif KR", "Noto Serif KR", "Batang", Georgia, serif',
    category: 'serif',
  },
];

/**
 * 6 Representative English Writing & Literary Fonts
 * (Shown alongside Pretendard when UI language is English; hidden when Korean)
 */
export const ENGLISH_ADDITIONAL_FONTS: FontOption[] = [
  {
    id: 'inter',
    name: 'Inter',
    cssFamily:
      '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    category: 'sans',
  },
  {
    id: 'open-sans',
    name: 'Open Sans',
    cssFamily:
      '"Open Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    category: 'sans',
  },
  {
    id: 'lora',
    name: 'Lora',
    cssFamily: '"Lora", Georgia, "Times New Roman", serif',
    category: 'serif',
  },
  {
    id: 'merriweather',
    name: 'Merriweather',
    cssFamily: '"Merriweather", Georgia, "Times New Roman", serif',
    category: 'serif',
  },
  {
    id: 'libre-baskerville',
    name: 'Libre Baskerville',
    cssFamily:
      '"Libre Baskerville", Baskerville, "Baskerville Old Face", Georgia, serif',
    category: 'serif',
  },
  {
    id: 'eb-garamond',
    name: 'EB Garamond',
    cssFamily: '"EB Garamond", Garamond, "Apple Garamond", Georgia, serif',
    category: 'serif',
  },
];

/**
 * 7 Built-in English Writing Fonts: Pretendard (default) + 6 representative English fonts
 */
export const ENGLISH_BUILTIN_FONTS: FontOption[] = [
  BUILTIN_FONTS[0],
  ...ENGLISH_ADDITIONAL_FONTS,
];

/**
 * Complete registry of all built-in fonts across locales for CSS resolution
 */
export const ALL_BUILTIN_FONTS: FontOption[] = [
  ...BUILTIN_FONTS,
  ...ENGLISH_ADDITIONAL_FONTS,
];

/**
 * Returns the built-in font list tailored to the active UI language:
 * - `'ko'`: Existing 7 Korean fonts (English-only fonts hidden)
 * - `'en'`: Pretendard + 6 representative English fonts (other Korean fonts hidden)
 */
export function getBuiltInFontsForLocale(locale: AppLocale): FontOption[] {
  return locale === 'en' ? ENGLISH_BUILTIN_FONTS : BUILTIN_FONTS;
}

const registeredCustomFaces = new Map<string, FontFace>();

function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('폰트 파일을 ArrayBuffer로 읽지 못했습니다.'));
      }
    };
    reader.onerror = () =>
      reject(reader.error || new Error('폰트 파일 읽기 오류'));
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Registers a binary font buffer into `document.fonts` via the browser FontFace API.
 */
export async function registerCustomFontFace(
  id: string,
  cssFamilyName: string,
  buffer: ArrayBuffer
): Promise<void> {
  if (
    typeof window === 'undefined' ||
    typeof FontFace === 'undefined' ||
    typeof document === 'undefined' ||
    !document.fonts
  ) {
    return;
  }

  // Clone buffer so FontFace never detaches the ArrayBuffer saved in IndexedDB
  const clonedBuffer = buffer.slice(0);
  const face = new FontFace(cssFamilyName, clonedBuffer);
  const loadedFace = await face.load();

  const prev = registeredCustomFaces.get(id);
  if (prev) {
    document.fonts.delete(prev);
  }
  document.fonts.add(loadedFace);
  registeredCustomFaces.set(id, loadedFace);
}

/**
 * Imports a user-selected .ttf or .otf file after verifying extension, 30 MiB size cap,
 * and TrueType/OpenType sfnt magic bytes, registers it via FontFace API, and saves it in IndexedDB.
 */
export async function importCustomFontFile(file: File): Promise<CustomFontMeta> {
  const extMatch = file.name.match(/\.(ttf|otf)$/i);
  if (!extMatch) {
    throw new Error('지원하지 않는 파일 형식입니다. (.ttf 또는 .otf 파일만 가능)');
  }

  if (typeof file.size === 'number' && file.size > MAX_CUSTOM_FONT_FILE_BYTES) {
    throw new Error(
      `폰트 파일 크기가 허용 한도(최대 30MB)를 초과했습니다. (${Math.round(
        file.size / (1024 * 1024)
      )}MB)`
    );
  }

  const buffer = await readFileAsArrayBuffer(file);
  if (buffer.byteLength > MAX_CUSTOM_FONT_FILE_BYTES) {
    throw new Error('폰트 파일 크기가 허용 한도(최대 30MB)를 초과했습니다.');
  }
  if (!isValidFontMagicBytes(buffer)) {
    throw new Error(
      '유효하지 않거나 손상된 폰트 파일입니다. 정상적인 TrueType(.ttf) 또는 OpenType(.otf) 파일인지 확인해 주세요.'
    );
  }

  const rawDisplayName = file.name
    .replace(/\.(ttf|otf)$/i, '')
    .replace(/[\r\n\0"\\]/g, '')
    .trim()
    .slice(0, 80);
  const displayName = rawDisplayName || '사용자 커스텀 폰트';
  const uniqueSuffix = `${Date.now().toString(36)}_${generateCsprngToken(6)}`;
  const id = `custom-font-${uniqueSuffix}`;
  const cssFamilyName = `ScrivCustomFont_${uniqueSuffix}`;

  await registerCustomFontFace(id, cssFamilyName, buffer);

  const record: StoredCustomFontRecord = {
    id,
    name: displayName,
    cssFamily: cssFamilyName,
    fileName: file.name.slice(0, 120),
    mimeType:
      extMatch[1].toLowerCase() === 'otf' ? 'font/otf' : 'font/ttf',
    addedAt: new Date().toISOString(),
    data: buffer,
  };

  await saveCustomFontToDb(record);

  const { data: _omitted, ...meta } = record;
  void _omitted;
  return meta;
}

/**
 * Loads all custom fonts stored in IndexedDB (`custom_fonts`) on app startup
 * and registers each one into `document.fonts`.
 */
export async function hydrateCustomFontsOnBoot(): Promise<CustomFontMeta[]> {
  const stored = await loadAllCustomFontsFromDb();
  const metas: CustomFontMeta[] = [];

  for (const record of stored) {
    try {
      if (
        !record.data ||
        record.data.byteLength > MAX_CUSTOM_FONT_FILE_BYTES ||
        !isValidFontMagicBytes(record.data)
      ) {
        continue;
      }
      await registerCustomFontFace(record.id, record.cssFamily, record.data);
      metas.push({
        id: record.id,
        name: record.name,
        cssFamily: record.cssFamily,
        fileName: record.fileName,
        mimeType: record.mimeType,
        addedAt: record.addedAt,
      });
    } catch (err) {
      console.warn(`커스텀 폰트 로드 실패 (${record.name}):`, err);
    }
  }

  return metas;
}

/**
 * Removes a custom font from both `document.fonts` and IndexedDB (`custom_fonts`).
 */
export async function removeCustomFont(id: string): Promise<void> {
  const face = registeredCustomFaces.get(id);
  if (face && typeof document !== 'undefined' && document.fonts) {
    document.fonts.delete(face);
  }
  registeredCustomFaces.delete(id);
  await deleteCustomFontFromDb(id);
}

/**
 * Resolves a fontId (built-in Korean/English or custom) into a full CSS font-family value.
 */
export function resolveFontFamilyCss(
  fontId: string,
  customFonts: CustomFontMeta[]
): string {
  const builtIn = ALL_BUILTIN_FONTS.find((f) => f.id === fontId);
  if (builtIn) {
    return builtIn.cssFamily;
  }

  const custom = customFonts.find((f) => f.id === fontId);
  if (custom) {
    return `"${custom.cssFamily}", "Pretendard", "Malgun Gothic", sans-serif`;
  }

  return BUILTIN_FONTS[0].cssFamily;
}

export function getAllFontOptions(
  customFonts: CustomFontMeta[],
  locale: AppLocale = 'ko'
): FontOption[] {
  const builtInForLocale = getBuiltInFontsForLocale(locale);
  const customTag = locale === 'en' ? 'Custom' : '커스텀';
  const customOptions: FontOption[] = customFonts.map((c) => ({
    id: c.id,
    name: `${c.name} (${customTag})`,
    cssFamily: `"${c.cssFamily}", sans-serif`,
    category: 'custom',
    isCustom: true,
    fileName: c.fileName,
  }));

  return [...builtInForLocale, ...customOptions];
}
