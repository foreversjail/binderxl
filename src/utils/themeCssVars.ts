import {
  CustomFontMeta,
  MobilePane,
  TypographyThemeConfig,
} from '../types/scrivener';
import { resolveFontFamilyCss } from '../lib/fonts';

interface AndroidSystemBarBridge {
  setSystemBarStyle?: (colorHex: string, isDarkTheme: boolean) => void;
}

declare global {
  interface Window {
    __SCRIV_ANDROID_UI__?: AndroidSystemBarBridge;
  }
}

export function normalizeHexColor(input: string, fallback = '#000000'): string {
  const trimmed = input.trim();
  const hex3 = /^#?([0-9a-fA-F]{3})$/.exec(trimmed);
  if (hex3) {
    const [r, g, b] = hex3[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const hex6 = /^#?([0-9a-fA-F]{6})$/.exec(trimmed);
  if (hex6) {
    return `#${hex6[1].toUpperCase()}`;
  }
  return fallback;
}

export function isValidHexColor(input: string): boolean {
  return /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(input.trim());
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHexColor(hex, '#FBFBF9').slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function mixRgb(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number },
  weightB: number
): string {
  const wA = 1 - weightB;
  return rgbToHex(
    a.r * wA + b.r * weightB,
    a.g * wA + b.g * weightB,
    a.b * wA + b.b * weightB
  );
}

export function isDarkHexColor(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  // Relative perceptual luminance
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.46;
}

export function derivePaneSurfaces(backgroundColor: string): {
  editorSurface: string;
  sheetsSurface: string;
  librarySurface: string;
  dark: boolean;
} {
  const bgHex = normalizeHexColor(backgroundColor, '#FBFBF9');
  const dark = isDarkHexColor(bgHex);
  const bgRgb = hexToRgb(bgHex);
  const shadeTarget = { r: 0, g: 0, b: 0 };

  const sheetsSurface = dark
    ? mixRgb(bgRgb, shadeTarget, 0.16)
    : mixRgb(bgRgb, shadeTarget, 0.022);
  const librarySurface = dark
    ? mixRgb(bgRgb, shadeTarget, 0.3)
    : mixRgb(bgRgb, shadeTarget, 0.048);

  return {
    editorSurface: bgHex,
    sheetsSurface,
    librarySurface,
    dark,
  };
}

/**
 * Synchronizes Android native status/navigation bar background color & icon contrast
 * (`MainActivity.SystemBarBridge`) as well as browser `<meta name="theme-color">`.
 */
export function syncAndroidSystemBars(
  surfaceHex: string,
  isDarkTheme: boolean
): void {
  const normalized = normalizeHexColor(
    surfaceHex,
    isDarkTheme ? '#1B1C1F' : '#FBFBF9'
  );

  if (typeof document !== 'undefined' && document.head) {
    let meta = document.head.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]'
    );
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    meta.content = normalized;
  }

  if (typeof window !== 'undefined') {
    try {
      window.__SCRIV_ANDROID_UI__?.setSystemBarStyle?.(normalized, isDarkTheme);
    } catch {
      // Ignore bridge errors in non-Android environments
    }
  }
}

export function syncMobilePaneSystemBars(
  config: TypographyThemeConfig,
  activeMobilePane: MobilePane,
  isMobile: boolean
): void {
  const { editorSurface, sheetsSurface, librarySurface, dark } =
    derivePaneSurfaces(config.backgroundColor);

  const targetSurface = !isMobile
    ? editorSurface
    : activeMobilePane === 'library'
      ? librarySurface
      : activeMobilePane === 'sheets'
        ? sheetsSurface
        : editorSurface;

  syncAndroidSystemBars(targetSurface, dark);
}

/**
 * Applies all Step 3 Theme & Typography CSS Custom Properties to `document.documentElement`
 * so the Editor and Ulysses 3-pane chrome update in real time.
 */
export function applyThemeCssVariables(
  config: TypographyThemeConfig,
  customFonts: CustomFontMeta[]
): void {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const { editorSurface: bgHex, sheetsSurface, librarySurface, dark } =
    derivePaneSurfaces(config.backgroundColor);
  const textHex = normalizeHexColor(config.textColor, '#1D1E20');
  const accentHex = normalizeHexColor(config.accentColor, '#6DBBCA');
  const fontFamilyCss = resolveFontFamilyCss(config.fontId, customFonts);

  const bgRgb = hexToRgb(bgHex);
  const textRgb = hexToRgb(textHex);
  const accentRgb = hexToRgb(accentHex);

  const secondaryText = mixRgb(textRgb, bgRgb, 0.34);
  const mutedText = mixRgb(textRgb, bgRgb, 0.54);

  // Core Editor CSS Custom Properties (Section 3 & 5 of direction/3.md)
  root.style.setProperty('--editor-bg', bgHex);
  root.style.setProperty('--editor-text', textHex);
  root.style.setProperty('--editor-accent', accentHex);
  root.style.setProperty('--editor-font-family', fontFamilyCss);
  root.style.setProperty('--editor-font-size', `${config.fontSize}px`);
  root.style.setProperty('--editor-line-height', String(config.lineHeight));
  root.style.setProperty('--para-spacing', `${config.paragraphSpacing}px`);
  root.style.setProperty('--text-indent', `${config.textIndent}em`);
  root.style.setProperty('--editor-padding-x', `${config.editorPaddingX}px`);

  // Harmonized 3-Pane Workspace Tokens
  root.style.setProperty('--surface-editor', bgHex);
  root.style.setProperty('--surface-sheets', sheetsSurface);
  root.style.setProperty('--surface-library', librarySurface);
  root.style.setProperty('--text-primary', textHex);
  root.style.setProperty('--text-secondary', secondaryText);
  root.style.setProperty('--text-muted', mutedText);
  root.style.setProperty('--accent', accentHex);
  root.style.setProperty(
    '--divider',
    dark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.06)'
  );
  root.style.setProperty(
    '--selection-bg',
    `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, ${dark ? 0.22 : 0.12})`
  );

  if (dark) {
    root.classList.add('dark');
    root.setAttribute('data-theme', 'dark');
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.setAttribute('data-theme', 'light');
    root.style.colorScheme = 'light';
  }

  syncAndroidSystemBars(bgHex, dark);
}
