import { AppLocale, CustomFontMeta, FontOption } from '../types/scrivener';
import {
  deleteCustomFontFromDb,
  loadAllCustomFontsFromDb,
  saveCustomFontToDb,
  StoredCustomFontRecord,
} from './db';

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
 * Imports a user-selected .ttf or .otf file, registers it immediately via FontFace API,
 * and saves its binary ArrayBuffer permanently in IndexedDB (`custom_fonts` store).
 */
export async function importCustomFontFile(file: File): Promise<CustomFontMeta> {
  const extMatch = file.name.match(/\.(ttf|otf)$/i);
  if (!extMatch) {
    throw new Error('지원하지 않는 파일 형식입니다. (.ttf 또는 .otf 파일만 가능)');
  }

  const rawDisplayName = file.name.replace(/\.(ttf|otf)$/i, '').trim();
  const displayName = rawDisplayName || '사용자 커스텀 폰트';
  const uniqueSuffix = `${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 7)}`;
  const id = `custom-font-${uniqueSuffix}`;
  const cssFamilyName = `ScrivCustomFont_${uniqueSuffix}`;

  const buffer = await readFileAsArrayBuffer(file);
  await registerCustomFontFace(id, cssFamilyName, buffer);

  const record: StoredCustomFontRecord = {
    id,
    name: displayName,
    cssFamily: cssFamilyName,
    fileName: file.name,
    mimeType:
      file.type ||
      (extMatch[1].toLowerCase() === 'otf' ? 'font/otf' : 'font/ttf'),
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
