import { beforeEach, describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  BUILTIN_FONTS,
  ENGLISH_ADDITIONAL_FONTS,
  ENGLISH_BUILTIN_FONTS,
  getBuiltInFontsForLocale,
  importCustomFontFile,
  resolveFontFamilyCss,
} from '../../fonts';
import {
  BUILTIN_PRESETS,
  ULYSSES_DARK_CONFIG,
  ULYSSES_LIGHT_CONFIG,
  useThemeStudioStore,
} from '../../../store/useThemeStudioStore';
import { applyThemeCssVariables } from '../../../utils/themeCssVars';

describe('Step 3: Theme & Typography Preset Studio and Font System', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useThemeStudioStore.setState({
      activeConfig: { ...ULYSSES_LIGHT_CONFIG },
      activePresetId: 'builtin-ulysses-light',
      customPresets: [],
      customFonts: [],
      fontsHydrated: true,
    });
  });

  it('provides locale-tailored built-in fonts (7 Korean fonts in ko, Pretendard + 6 English fonts in en)', () => {
    const koIds = BUILTIN_FONTS.map((f) => f.id);
    expect(koIds).toEqual([
      'pretendard',
      'ridibatang',
      'nanum-myeongjo',
      'noto-sans-kr',
      'noto-serif-kr',
      'source-han-sans-kr',
      'source-han-serif-kr',
    ]);
    expect(getBuiltInFontsForLocale('ko').map((f) => f.id)).toEqual(koIds);

    expect(ENGLISH_ADDITIONAL_FONTS).toHaveLength(6);
    const enIds = getBuiltInFontsForLocale('en').map((f) => f.id);
    expect(enIds).toEqual([
      'pretendard',
      'inter',
      'open-sans',
      'lora',
      'merriweather',
      'libre-baskerville',
      'eb-garamond',
    ]);
    expect(ENGLISH_BUILTIN_FONTS.map((f) => f.id)).toEqual(enIds);

    expect(resolveFontFamilyCss('ridibatang', [])).toContain('RIDIBatang');
    expect(resolveFontFamilyCss('source-han-serif-kr', [])).toContain(
      'Source Han Serif KR'
    );
    expect(resolveFontFamilyCss('inter', [])).toContain('Inter');
    expect(resolveFontFamilyCss('lora', [])).toContain('Lora');
    expect(resolveFontFamilyCss('eb-garamond', [])).toContain('EB Garamond');
  });

  it('applies real-time CSS Custom Properties (--para-spacing, --text-indent, colors, font) to documentElement', () => {
    applyThemeCssVariables(
      {
        backgroundColor: '#1B1C1F',
        textColor: '#E2E4E9',
        accentColor: '#3898FF',
        fontId: 'nanum-myeongjo',
        fontSize: 20,
        lineHeight: 2.0,
        paragraphSpacing: 24,
        textIndent: 1.5,
        editorPaddingX: 64,
      },
      []
    );

    const root = document.documentElement;
    expect(root.style.getPropertyValue('--editor-bg')).toBe('#1B1C1F');
    expect(root.style.getPropertyValue('--editor-text')).toBe('#E2E4E9');
    expect(root.style.getPropertyValue('--editor-accent')).toBe('#3898FF');
    expect(root.style.getPropertyValue('--editor-font-size')).toBe('20px');
    expect(root.style.getPropertyValue('--editor-line-height')).toBe('2');
    expect(root.style.getPropertyValue('--para-spacing')).toBe('24px');
    expect(root.style.getPropertyValue('--text-indent')).toBe('1.5em');
    expect(root.style.getPropertyValue('--editor-padding-x')).toBe('64px');
    expect(root.classList.contains('dark')).toBe(true);
  });

  it('supports built-in Light/Dark presets and custom preset create, load, overwrite, rename, delete, and localStorage persistence', () => {
    expect(BUILTIN_PRESETS).toHaveLength(2);
    expect(ULYSSES_LIGHT_CONFIG.accentColor).toBe('#6DBBCA');
    expect(ULYSSES_DARK_CONFIG.accentColor).toBe('#6E9CA6');
    expect(BUILTIN_PRESETS[0].config.accentColor).toBe('#6DBBCA');
    expect(BUILTIN_PRESETS[1].config.accentColor).toBe('#6E9CA6');
    expect(BUILTIN_PRESETS[0].name).toBe('라이트 테마');
    expect(BUILTIN_PRESETS[1].name).toBe('다크 테마');
    for (const preset of BUILTIN_PRESETS) {
      expect(preset.name).not.toMatch(/ulysses|율리시스/i);
    }

    const store = useThemeStudioStore.getState();
    store.updateConfig({
      fontId: 'ridibatang',
      fontSize: 19,
      lineHeight: 1.95,
      paragraphSpacing: 18,
      textIndent: 1.0,
      backgroundColor: '#16181D',
      textColor: '#EAECEF',
      accentColor: '#F59E0B',
    });

    const created = useThemeStudioStore
      .getState()
      .saveCurrentAsNewPreset('새벽 집필용 리디바탕');
    expect(useThemeStudioStore.getState().customPresets).toHaveLength(1);
    expect(created.config.fontId).toBe('ridibatang');
    expect(created.config.textIndent).toBe(1.0);

    // Switch to built-in Light preset, then one-touch reload custom preset
    useThemeStudioStore.getState().applyPreset('builtin-ulysses-light');
    expect(useThemeStudioStore.getState().activeConfig.fontId).toBe(
      'pretendard'
    );

    useThemeStudioStore.getState().applyPreset(created.id);
    expect(useThemeStudioStore.getState().activeConfig.fontId).toBe(
      'ridibatang'
    );
    expect(useThemeStudioStore.getState().activeConfig.fontSize).toBe(19);

    // Overwrite & rename
    useThemeStudioStore.getState().updateConfig({ fontSize: 22 });
    useThemeStudioStore.getState().overwriteCustomPreset(created.id);
    useThemeStudioStore
      .getState()
      .renameCustomPreset(created.id, '심야 리디바탕 22px');

    const updatedPreset = useThemeStudioStore.getState().customPresets[0];
    expect(updatedPreset.name).toBe('심야 리디바탕 22px');
    expect(updatedPreset.config.fontSize).toBe(22);

    // Verify Zustand persist wrote to localStorage
    const persistedJson = window.localStorage.getItem(
      'binderxl-theme-studio-v1'
    );
    expect(persistedJson).toContain('심야 리디바탕 22px');

    // Delete
    useThemeStudioStore.getState().deleteCustomPreset(created.id);
    expect(useThemeStudioStore.getState().customPresets).toHaveLength(0);
  });

  it('validates and imports .ttf / .otf custom font files cleanly', async () => {
    const invalidFile = new File(
      [new Uint8Array([1, 2, 3])],
      'not-a-font.txt',
      {
        type: 'text/plain',
      }
    );
    await expect(importCustomFontFile(invalidFile)).rejects.toThrow(
      /\.ttf 또는 \.otf/
    );

    const validOtfFile = new File(
      [new Uint8Array([0x4f, 0x54, 0x54, 0x4f])],
      'MaruBuri-Regular.otf',
      { type: 'font/otf' }
    );
    const meta = await importCustomFontFile(validOtfFile);
    expect(meta.name).toBe('MaruBuri-Regular');
    expect(meta.fileName).toBe('MaruBuri-Regular.otf');
    expect(resolveFontFamilyCss(meta.id, [meta])).toContain(meta.cssFamily);
  });

  it('renders each plain-text paragraph as an individual .cm-line block element in CodeMirror 6', () => {
    const host = document.createElement('div');
    host.className = 'scriv-prose-editor';
    document.body.appendChild(host);

    const view = new EditorView({
      state: EditorState.create({
        doc: '첫 번째 문단입니다.\n두 번째 문단입니다.\n세 번째 문단입니다.',
        extensions: [EditorView.lineWrapping],
      }),
      parent: host,
    });

    const lines = host.querySelectorAll('.cm-line');
    expect(lines).toHaveLength(3);
    expect(lines[0].textContent).toBe('첫 번째 문단입니다.');
    expect(lines[1].textContent).toBe('두 번째 문단입니다.');
    expect(view.state.doc.toString()).toBe(
      '첫 번째 문단입니다.\n두 번째 문단입니다.\n세 번째 문단입니다.'
    );

    view.destroy();
    host.remove();
  });
});
