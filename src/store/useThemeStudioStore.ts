import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  CustomFontMeta,
  ThemeTypographyPreset,
  TypographyThemeConfig,
} from '../types/scrivener';
import {
  hydrateCustomFontsOnBoot,
  importCustomFontFile,
  removeCustomFont,
} from '../lib/fonts';

export const ULYSSES_LIGHT_CONFIG: TypographyThemeConfig = {
  backgroundColor: '#FFFFFF',
  textColor: '#202020',
  accentColor: '#6DBBCA',
  fontId: 'pretendard',
  fontSize: 17,
  lineHeight: 1.85,
  paragraphSpacing: 14,
  textIndent: 0,
  editorPaddingX: 48,
};

export const ULYSSES_DARK_CONFIG: TypographyThemeConfig = {
  backgroundColor: '#1B1C1F',
  textColor: '#E2E4E9',
  accentColor: '#6E9CA6',
  fontId: 'pretendard',
  fontSize: 17,
  lineHeight: 1.85,
  paragraphSpacing: 14,
  textIndent: 0,
  editorPaddingX: 48,
};

export const BUILTIN_PRESETS: ThemeTypographyPreset[] = [
  {
    id: 'builtin-ulysses-light',
    name: '라이트 테마',
    isBuiltIn: true,
    config: ULYSSES_LIGHT_CONFIG,
  },
  {
    id: 'builtin-ulysses-dark',
    name: '다크 테마',
    isBuiltIn: true,
    config: ULYSSES_DARK_CONFIG,
  },
];

interface ThemeStudioState {
  activeConfig: TypographyThemeConfig;
  activePresetId: string | null;
  customPresets: ThemeTypographyPreset[];
  customFonts: CustomFontMeta[];
  fontsHydrated: boolean;

  // Step 4 Writing Focus & Smart Punctuation Toggles
  smartPunctuation: boolean;
  typewriterMode: boolean;
  paragraphFocus: boolean;

  // Config & Preset actions
  updateConfig: (partial: Partial<TypographyThemeConfig>) => void;
  applyPreset: (presetId: string) => void;
  saveCurrentAsNewPreset: (name: string) => ThemeTypographyPreset;
  overwriteCustomPreset: (presetId: string) => void;
  renameCustomPreset: (presetId: string, newName: string) => void;
  deleteCustomPreset: (presetId: string) => void;

  // Step 4 Writing Feature actions
  setSmartPunctuation: (enabled: boolean) => void;
  toggleSmartPunctuation: () => void;
  setTypewriterMode: (enabled: boolean) => void;
  toggleTypewriterMode: () => void;
  setParagraphFocus: (enabled: boolean) => void;
  toggleParagraphFocus: () => void;

  // Custom Font actions
  hydrateCustomFonts: () => Promise<void>;
  addCustomFontFromFile: (file: File) => Promise<CustomFontMeta>;
  deleteCustomFont: (fontId: string) => Promise<void>;
}

const memoryFallbackStorage = (() => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
})();

export const useThemeStudioStore = create<ThemeStudioState>()(
  persist(
    (set, get) => ({
      activeConfig: { ...ULYSSES_LIGHT_CONFIG },
      activePresetId: 'builtin-ulysses-light',
      customPresets: [],
      customFonts: [],
      fontsHydrated: false,

      smartPunctuation: true,
      typewriterMode: false,
      paragraphFocus: false,

      updateConfig: (partial) => {
        set((state) => ({
          activeConfig: {
            ...state.activeConfig,
            ...partial,
          },
        }));
      },

      applyPreset: (presetId) => {
        const state = get();
        const allPresets = [...BUILTIN_PRESETS, ...state.customPresets];
        const found = allPresets.find((p) => p.id === presetId);
        if (!found) return;

        set({
          activeConfig: { ...found.config },
          activePresetId: found.id,
        });
      },

      saveCurrentAsNewPreset: (name) => {
        const trimmedName = name.trim() || '나만의 조판 프리셋';
        const id = `preset-${Date.now().toString(36)}-${Math.random()
          .toString(36)
          .slice(2, 6)}`;
        const newPreset: ThemeTypographyPreset = {
          id,
          name: trimmedName,
          isBuiltIn: false,
          config: { ...get().activeConfig },
          updatedAt: new Date().toISOString(),
        };

        set((state) => ({
          customPresets: [...state.customPresets, newPreset],
          activePresetId: id,
        }));

        return newPreset;
      },

      overwriteCustomPreset: (presetId) => {
        set((state) => ({
          customPresets: state.customPresets.map((preset) =>
            preset.id === presetId && !preset.isBuiltIn
              ? {
                  ...preset,
                  config: { ...state.activeConfig },
                  updatedAt: new Date().toISOString(),
                }
              : preset
          ),
          activePresetId: presetId,
        }));
      },

      renameCustomPreset: (presetId, newName) => {
        const trimmed = newName.trim();
        if (!trimmed) return;
        set((state) => ({
          customPresets: state.customPresets.map((preset) =>
            preset.id === presetId && !preset.isBuiltIn
              ? {
                  ...preset,
                  name: trimmed,
                  updatedAt: new Date().toISOString(),
                }
              : preset
          ),
        }));
      },

      deleteCustomPreset: (presetId) => {
        set((state) => ({
          customPresets: state.customPresets.filter(
            (preset) => preset.id !== presetId || preset.isBuiltIn
          ),
          activePresetId:
            state.activePresetId === presetId ? null : state.activePresetId,
        }));
      },

      setSmartPunctuation: (enabled) => set({ smartPunctuation: enabled }),
      toggleSmartPunctuation: () =>
        set((state) => ({ smartPunctuation: !state.smartPunctuation })),

      setTypewriterMode: (enabled) => set({ typewriterMode: enabled }),
      toggleTypewriterMode: () =>
        set((state) => ({ typewriterMode: !state.typewriterMode })),

      setParagraphFocus: (enabled) => set({ paragraphFocus: enabled }),
      toggleParagraphFocus: () =>
        set((state) => ({ paragraphFocus: !state.paragraphFocus })),

      hydrateCustomFonts: async () => {
        const loaded = await hydrateCustomFontsOnBoot();
        set((state) => {
          const activeFontId = state.activeConfig.fontId;
          const isCustomMissing =
            activeFontId.startsWith('custom-font-') &&
            !loaded.some((f) => f.id === activeFontId);

          return {
            customFonts: loaded,
            fontsHydrated: true,
            ...(isCustomMissing
              ? {
                  activeConfig: {
                    ...state.activeConfig,
                    fontId: 'pretendard',
                  },
                }
              : {}),
          };
        });
      },

      addCustomFontFromFile: async (file) => {
        const meta = await importCustomFontFile(file);
        set((state) => ({
          customFonts: [...state.customFonts, meta],
          activeConfig: {
            ...state.activeConfig,
            fontId: meta.id,
          },
        }));
        return meta;
      },

      deleteCustomFont: async (fontId) => {
        await removeCustomFont(fontId);
        set((state) => ({
          customFonts: state.customFonts.filter((f) => f.id !== fontId),
          activeConfig:
            state.activeConfig.fontId === fontId
              ? { ...state.activeConfig, fontId: 'pretendard' }
              : state.activeConfig,
        }));
      },
    }),
    {
      name: 'binderxl-theme-studio-v1',
      version: 3,
      migrate: (persistedState: unknown, version: number) => {
        const state = (persistedState ?? {}) as Partial<ThemeStudioState>;
        if (version < 2 && state.activeConfig) {
          if (
            state.activePresetId === 'builtin-ulysses-light' &&
            state.activeConfig.accentColor?.toUpperCase() === '#007AFF'
          ) {
            state.activeConfig = {
              ...state.activeConfig,
              accentColor: '#6DBBCA',
            };
          } else if (
            state.activePresetId === 'builtin-ulysses-dark' &&
            state.activeConfig.accentColor?.toUpperCase() === '#3898FF'
          ) {
            state.activeConfig = {
              ...state.activeConfig,
              accentColor: '#6E9CA6',
            };
          }
        }
        if (version < 3 && state.activeConfig) {
          if (state.activePresetId === 'builtin-ulysses-light') {
            const prevBg = state.activeConfig.backgroundColor?.toUpperCase();
            const prevText = state.activeConfig.textColor?.toUpperCase();
            if (prevBg === '#FBFBF9' || prevBg === '#FAF8F5') {
              state.activeConfig = {
                ...state.activeConfig,
                backgroundColor: '#FFFFFF',
              };
            }
            if (prevText === '#1D1E20' || prevText === '#222222') {
              state.activeConfig = {
                ...state.activeConfig,
                textColor: '#202020',
              };
            }
          }
        }
        return state as ThemeStudioState;
      },
      storage: createJSONStorage(() =>
        typeof window !== 'undefined' && window.localStorage
          ? window.localStorage
          : memoryFallbackStorage
      ),
      partialize: (state) => ({
        activeConfig: state.activeConfig,
        activePresetId: state.activePresetId,
        customPresets: state.customPresets,
        smartPunctuation: state.smartPunctuation,
        typewriterMode: state.typewriterMode,
        paragraphFocus: state.paragraphFocus,
      }),
    }
  )
);
