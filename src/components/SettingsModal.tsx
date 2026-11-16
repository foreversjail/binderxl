import React, { useEffect, useRef, useState } from 'react';
import {
  AlignVerticalJustifyCenter,
  BookmarkPlus,
  Check,
  ChevronDown,
  Clock,
  DatabaseZap,
  Eye,
  FileCode2,
  FolderOpen,
  FolderSearch,
  Globe,
  Hash,
  LogOut,
  Palette,
  Quote,
  RefreshCw,
  Save,
  Smartphone,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { getBuiltInFontsForLocale } from '../lib/fonts';
import { useI18n } from '../lib/i18n';
import { getScrivenerPaths } from '../lib/scrivener';
import { DisallowedNonLocalUriError } from '../lib/storage';
import { useScrivStore } from '../store/useScrivStore';
import {
  BUILTIN_PRESETS,
  useThemeStudioStore,
} from '../store/useThemeStudioStore';
import {
  CounterMode,
  DEFAULT_AUTO_SAVE_INTERVAL_SEC,
  LanguagePreference,
  MAX_AUTO_SAVE_INTERVAL_SEC,
  MIN_AUTO_SAVE_INTERVAL_SEC,
  normalizeAutoSaveIntervalSec,
} from '../types/scrivener';
import {
  isDarkHexColor,
  isValidHexColor,
  normalizeHexColor,
} from '../utils/themeCssVars';
import { DropboxLogoIcon, GoogleDriveLogoIcon } from './LibraryPane';

interface HexColorFieldProps {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}

const HexColorField: React.FC<HexColorFieldProps> = ({
  label,
  value,
  onChange,
}) => {
  const { t } = useI18n();
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value.toUpperCase());
  }, [value]);

  const handleTextChange = (raw: string) => {
    setDraft(raw);
    if (isValidHexColor(raw)) {
      onChange(normalizeHexColor(raw, value));
    }
  };

  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs font-medium text-[var(--text-primary)]">
        {label}
      </span>
      <div className="flex items-center gap-2">
        <label className="relative flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)]">
          <span
            className="h-6 w-6 rounded-lg border border-black/15 shadow-sm dark:border-white/20"
            style={{ backgroundColor: normalizeHexColor(value, '#000000') }}
          />
          <input
            type="color"
            value={normalizeHexColor(value, '#000000')}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            aria-label={t.settings.colorPickerAria(label)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <input
          type="text"
          value={draft}
          maxLength={7}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={() => setDraft(normalizeHexColor(draft, value))}
          aria-label={t.settings.hexInputAria(label)}
          className="select-text min-h-[44px] w-24 rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] px-3 text-xs uppercase text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        />
      </div>
    </div>
  );
};

interface SliderFieldProps {
  label: string;
  displayValue: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (next: number) => void;
}

const SliderField: React.FC<SliderFieldProps> = ({
  label,
  displayValue,
  min,
  max,
  step,
  value,
  onChange,
}) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between text-xs">
      <span className="font-medium text-[var(--text-primary)]">{label}</span>
      <span className="tabular-nums text-[var(--accent)]">
        {displayValue}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ accentColor: 'var(--accent)' }}
      className="h-6 w-full cursor-pointer"
    />
  </div>
);

interface ToggleSwitchRowProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}

const ToggleSwitchRow: React.FC<ToggleSwitchRowProps> = ({
  icon,
  title,
  description,
  checked,
  onToggle,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--binder-hover)]"
  >
    <span className="flex min-w-0 items-center gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--selection-bg)] text-[var(--accent)]">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-[var(--text-primary)]">
          {title}
        </span>
        <span className="mt-0.5 block text-[11px] leading-snug text-[var(--text-muted)]">
          {description}
        </span>
      </span>
    </span>
    <span
      className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--divider)]'
      }`}
    >
      <span
        className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </span>
  </button>
);

const AUTO_SAVE_PRESET_SECONDS = [10, 30, 60, 100, 300] as const;

interface LanguageSettingsSectionProps {
  language: LanguagePreference;
  onChangeLanguage: (language: LanguagePreference) => void;
}

const LanguageSettingsSection: React.FC<LanguageSettingsSectionProps> = ({
  language,
  onChangeLanguage,
}) => {
  const { locale, t } = useI18n();
  const resolvedLabel = locale === 'ko' ? '한국어' : 'English';

  const options: {
    id: LanguagePreference;
    title: string;
    desc: string;
  }[] = [
    {
      id: 'ko',
      title: t.settings.language.options.ko,
      desc: t.settings.language.options.koDesc,
    },
    {
      id: 'en',
      title: t.settings.language.options.en,
      desc: t.settings.language.options.enDesc,
    },
  ];

  return (
    <section className="space-y-2.5" data-testid="language-settings-section">
      <div className="flex items-center gap-1.5">
        <Globe className="h-3.5 w-3.5 text-[var(--accent)]" />
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {t.settings.language.sectionTitle}
        </h3>
      </div>

      <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
        {t.settings.language.description(resolvedLabel)}
      </p>

      <div
        role="radiogroup"
        aria-label={t.settings.language.selectAria}
        className="space-y-2"
      >
        {options.map((opt) => {
          const selected = locale === opt.id && (language === 'ko' || language === 'en' ? language === opt.id : locale === opt.id);
          return (
            <label
              key={opt.id}
              className={`flex min-h-[50px] cursor-pointer items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 transition-all ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--selection-bg)]'
                  : 'border-[var(--divider)] bg-[var(--surface-sheets)] hover:bg-[var(--binder-hover)]'
              }`}
            >
              <span className="flex items-center gap-3">
                <input
                  type="radio"
                  name="app-language"
                  value={opt.id}
                  checked={selected}
                  onChange={() => onChangeLanguage(opt.id)}
                  style={{ accentColor: 'var(--accent)' }}
                  className="h-4 w-4 cursor-pointer"
                />
                <span>
                  <span className="block text-xs font-semibold text-[var(--text-primary)]">
                    {opt.title}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                    {opt.desc}
                  </span>
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </section>
  );
};

interface AutoSaveSettingsSectionProps {
  autoSaveEnabled: boolean;
  autoSaveIntervalSec: number;
  onUpdate: (partial: {
    autoSaveEnabled?: boolean;
    autoSaveIntervalSec?: number;
  }) => void;
}

const AutoSaveSettingsSection: React.FC<AutoSaveSettingsSectionProps> = ({
  autoSaveEnabled,
  autoSaveIntervalSec,
  onUpdate,
}) => {
  const { t } = useI18n();
  const [draftSec, setDraftSec] = useState(String(autoSaveIntervalSec));

  useEffect(() => {
    setDraftSec(String(autoSaveIntervalSec));
  }, [autoSaveIntervalSec]);

  const commitDraftSeconds = (raw: string) => {
    const normalized = normalizeAutoSaveIntervalSec(raw);
    setDraftSec(String(normalized));
    if (normalized !== autoSaveIntervalSec) {
      onUpdate({ autoSaveIntervalSec: normalized });
    }
  };

  return (
    <section className="space-y-2.5" data-testid="autosave-settings-section">
      <div className="flex items-center gap-1.5">
        <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {t.settings.autoSave.sectionTitle}
        </h3>
      </div>

      <ToggleSwitchRow
        icon={<Save className="h-4 w-4" />}
        title={t.settings.autoSave.toggleTitle}
        description={
          autoSaveEnabled
            ? t.settings.autoSave.enabledDesc(autoSaveIntervalSec)
            : t.settings.autoSave.disabledDesc
        }
        checked={autoSaveEnabled}
        onToggle={() => onUpdate({ autoSaveEnabled: !autoSaveEnabled })}
      />

      <div
        className={`space-y-2.5 rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] p-3.5 transition-opacity ${
          autoSaveEnabled ? 'opacity-100' : 'opacity-50'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="block text-xs font-semibold text-[var(--text-primary)]">
              {t.settings.autoSave.intervalTitle}
            </span>
            <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
              {t.settings.autoSave.intervalRangeHint(
                DEFAULT_AUTO_SAVE_INTERVAL_SEC,
                MIN_AUTO_SAVE_INTERVAL_SEC,
                MAX_AUTO_SAVE_INTERVAL_SEC
              )}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="number"
              inputMode="numeric"
              min={MIN_AUTO_SAVE_INTERVAL_SEC}
              max={MAX_AUTO_SAVE_INTERVAL_SEC}
              step={1}
              disabled={!autoSaveEnabled}
              aria-label={t.settings.autoSave.intervalInputAria}
              value={draftSec}
              onChange={(e) => {
                const raw = e.target.value;
                setDraftSec(raw);
                const parsed = Number(raw);
                if (
                  raw.trim() !== '' &&
                  Number.isFinite(parsed) &&
                  parsed >= MIN_AUTO_SAVE_INTERVAL_SEC &&
                  parsed <= MAX_AUTO_SAVE_INTERVAL_SEC
                ) {
                  onUpdate({ autoSaveIntervalSec: Math.round(parsed) });
                }
              }}
              onBlur={(e) => commitDraftSeconds(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              className="select-text min-h-[40px] w-24 rounded-lg bg-[var(--surface-editor)] px-3 text-right text-xs font-semibold tabular-nums text-[var(--text-primary)] outline-none ring-1 ring-[var(--divider)] focus:ring-[var(--accent)] disabled:cursor-not-allowed"
            />
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              {t.settings.autoSave.intervalUnitSuffix}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {AUTO_SAVE_PRESET_SECONDS.map((sec) => {
            const isSelected = autoSaveIntervalSec === sec;
            return (
              <button
                key={sec}
                type="button"
                disabled={!autoSaveEnabled}
                onClick={() => onUpdate({ autoSaveIntervalSec: sec })}
                className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed ${
                  isSelected
                    ? 'bg-[var(--accent)] text-white'
                    : 'border border-[var(--divider)] bg-[var(--surface-editor)] text-[var(--text-secondary)] hover:bg-[var(--binder-hover)]'
                }`}
              >
                {sec === DEFAULT_AUTO_SAVE_INTERVAL_SEC
                  ? t.settings.autoSave.presetDefault(sec)
                  : t.settings.autoSave.presetSec(sec)}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};

export type SettingsTabId = 'theme' | 'writing' | 'sync';

/**
 * Step 6 Section 1: Unified Ulysses-Style Settings Modal
 * Organizes all Theme/Typography, Language/Writing Focus/Counter, and Cloud Sync/Account features
 * into 3 clean tabs: [테마 & 조판], [에디터 & 집필], [동기화 & 계정].
 */
export const SettingsModal: React.FC = () => {
  const { locale, t } = useI18n();
  const isSettingsOpen = useScrivStore((s) => s.isSettingsOpen);
  const setSettingsOpen = useScrivStore((s) => s.setSettingsOpen);
  const setProjectExplorerOpen = useScrivStore((s) => s.setProjectExplorerOpen);
  const settings = useScrivStore((s) => s.settings);
  const updateSettings = useScrivStore((s) => s.updateSettings);
  const storageKind = useScrivStore((s) => s.storageKind);
  const localProjectRoot = useScrivStore((s) => s.localProjectRoot);
  const isOAuthPending = useScrivStore((s) => s.isOAuthPending);
  const oauthPendingProvider = useScrivStore((s) => s.oauthPendingProvider);
  const driveStatus = useScrivStore((s) => s.driveStatus);
  const dropboxStatus = useScrivStore((s) => s.dropboxStatus);
  const startOneClickGoogleLogin = useScrivStore(
    (s) => s.startOneClickGoogleLogin
  );
  const startOneClickDropboxLogin = useScrivStore(
    (s) => s.startOneClickDropboxLogin
  );
  const pickAndOpenLocalFolder = useScrivStore((s) => s.pickAndOpenLocalFolder);
  const disconnectGoogleDrive = useScrivStore((s) => s.disconnectGoogleDrive);
  const disconnectDropbox = useScrivStore((s) => s.disconnectDropbox);
  const syncNow = useScrivStore((s) => s.syncNow);
  const clearOfflineCache = useScrivStore((s) => s.clearOfflineCache);
  const setNetworkOnline = useScrivStore((s) => s.setNetworkOnline);
  const projectName = useScrivStore((s) => s.projectName);
  const rawScrivxXml = useScrivStore((s) => s.rawScrivxXml);
  const rawFiles = useScrivStore((s) => s.rawFiles);
  const selectedSheetId = useScrivStore((s) => s.selectedSheetId);

  const activeConfig = useThemeStudioStore((s) => s.activeConfig);
  const activePresetId = useThemeStudioStore((s) => s.activePresetId);
  const customPresets = useThemeStudioStore((s) => s.customPresets);
  const customFonts = useThemeStudioStore((s) => s.customFonts);
  const smartPunctuation = useThemeStudioStore((s) => s.smartPunctuation);
  const typewriterMode = useThemeStudioStore((s) => s.typewriterMode);
  const paragraphFocus = useThemeStudioStore((s) => s.paragraphFocus);

  const updateConfig = useThemeStudioStore((s) => s.updateConfig);
  const applyPreset = useThemeStudioStore((s) => s.applyPreset);
  const saveCurrentAsNewPreset = useThemeStudioStore(
    (s) => s.saveCurrentAsNewPreset
  );
  const overwriteCustomPreset = useThemeStudioStore(
    (s) => s.overwriteCustomPreset
  );
  const deleteCustomPreset = useThemeStudioStore((s) => s.deleteCustomPreset);
  const addCustomFontFromFile = useThemeStudioStore(
    (s) => s.addCustomFontFromFile
  );
  const deleteCustomFont = useThemeStudioStore((s) => s.deleteCustomFont);
  const toggleSmartPunctuation = useThemeStudioStore(
    (s) => s.toggleSmartPunctuation
  );
  const toggleTypewriterMode = useThemeStudioStore(
    (s) => s.toggleTypewriterMode
  );
  const toggleParagraphFocus = useThemeStudioStore(
    (s) => s.toggleParagraphFocus
  );

  const [activeTab, setActiveTab] = useState<SettingsTabId>('theme');
  const [newPresetName, setNewPresetName] = useState('');
  const [presetFeedback, setPresetFeedback] = useState<string | null>(null);
  const [fontUploadMessage, setFontUploadMessage] = useState<string | null>(
    null
  );
  const [syncActionNotice, setSyncActionNotice] = useState<string | null>(null);
  const [localPickerError, setLocalPickerError] = useState<string | null>(null);
  const [isSyncingManual, setIsSyncingManual] = useState(false);
  const [showDevTools, setShowDevTools] = useState(false);
  const [showRawInspector, setShowRawInspector] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'scrivx' | 'rtf'>('scrivx');

  const fontFileInputRef = useRef<HTMLInputElement>(null);

  if (!isSettingsOpen) return null;

  const visibleBuiltInFonts = getBuiltInFontsForLocale(locale);

  const isCustomPresetSelected = Boolean(
    activePresetId && customPresets.some((p) => p.id === activePresetId)
  );

  const isDarkTheme = isDarkHexColor(activeConfig.backgroundColor);
  const dropdownBgHex = normalizeHexColor(
    activeConfig.backgroundColor,
    isDarkTheme ? '#1B1C1F' : '#FFFFFF'
  );
  const dropdownTextHex = normalizeHexColor(
    activeConfig.textColor,
    isDarkTheme ? '#E2E4E9' : '#202020'
  );
  const dropdownSelectStyle: React.CSSProperties = {
    backgroundColor: dropdownBgHex,
    color: dropdownTextHex,
    colorScheme: isDarkTheme ? 'dark' : 'light',
  };
  const dropdownOptionStyle: React.CSSProperties = {
    backgroundColor: dropdownBgHex,
    color: dropdownTextHex,
  };
  const dropdownDisabledOptionStyle: React.CSSProperties = {
    backgroundColor: dropdownBgHex,
    color: isDarkTheme ? '#94A3B8' : '#64748B',
  };

  const counterRadioOptions: {
    id: CounterMode;
    title: string;
    desc: string;
  }[] = [
    {
      id: 'chars',
      title: t.settings.writing.counterRadios.charsTitle,
      desc: t.settings.writing.counterRadios.charsDesc,
    },
    {
      id: 'charsNoSpace',
      title: t.settings.writing.counterRadios.charsNoSpaceTitle,
      desc: t.settings.writing.counterRadios.charsNoSpaceDesc,
    },
    {
      id: 'words',
      title: t.settings.writing.counterRadios.wordsTitle,
      desc: t.settings.writing.counterRadios.wordsDesc,
    },
  ];

  const paths = getScrivenerPaths(projectName, selectedSheetId ?? undefined);
  const activeRawRtf = selectedSheetId
    ? rawFiles[selectedSheetId]?.contentRtf ?? ''
    : '';

  const showTemporaryPresetFeedback = (msg: string) => {
    setPresetFeedback(msg);
    setTimeout(() => setPresetFeedback(null), 2600);
  };

  const showTemporarySyncNotice = (msg: string) => {
    setSyncActionNotice(msg);
    setTimeout(() => setSyncActionNotice(null), 3200);
  };

  const handleSaveNewPreset = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const label =
      newPresetName.trim() ||
      t.settings.theme.defaultCustomPresetName(customPresets.length + 1);
    const created = saveCurrentAsNewPreset(label);
    setNewPresetName('');
    showTemporaryPresetFeedback(t.settings.theme.presetSavedNotice(created.name));
  };

  const handleDeleteCurrentPreset = () => {
    if (!activePresetId || !isCustomPresetSelected) return;
    const target = customPresets.find((p) => p.id === activePresetId);
    deleteCustomPreset(activePresetId);
    showTemporaryPresetFeedback(
      t.settings.theme.presetDeletedNotice(
        target?.name ?? t.settings.theme.selectedPresetFallback
      )
    );
  };

  const handleFontFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const meta = await addCustomFontFromFile(file);
      setFontUploadMessage(t.settings.theme.fontLoadedNotice(meta.name));
      setTimeout(() => setFontUploadMessage(null), 3000);
    } catch (err) {
      setFontUploadMessage(
        err instanceof Error ? err.message : t.settings.theme.fontLoadFailed
      );
    }
  };

  const handleOneClickGoogleAccount = async () => {
    try {
      await startOneClickGoogleLogin();
      showTemporarySyncNotice(t.settings.sync.browserAuthStartedNotice);
    } catch (err) {
      showTemporarySyncNotice(
        err instanceof Error ? err.message : t.settings.sync.oauthOpenFailed
      );
    }
  };

  const handleOneClickDropboxAccount = async () => {
    try {
      await startOneClickDropboxLogin();
      showTemporarySyncNotice(t.settings.sync.dropboxBrowserAuthStartedNotice);
    } catch (err) {
      showTemporarySyncNotice(
        err instanceof Error
          ? err.message
          : t.settings.sync.dropboxOauthOpenFailed
      );
    }
  };

  const handlePickLocalFolderFromSettings = async () => {
    setLocalPickerError(null);
    try {
      const opened = await pickAndOpenLocalFolder();
      if (opened) {
        setSettingsOpen(false);
      }
    } catch (err) {
      const errMsg =
        err instanceof DisallowedNonLocalUriError
          ? err.reason === 'google-drive'
            ? t.explorer.blockedGoogleDriveInLocalError
            : t.explorer.blockedExternalCloudInLocalError
          : err instanceof Error
            ? err.message
            : t.library.openLocalFailed;
      setLocalPickerError(errMsg);
      showTemporarySyncNotice(errMsg);
    }
  };

  const handleManualSyncNow = async () => {
    setIsSyncingManual(true);
    try {
      await syncNow();
      const latest = useScrivStore.getState();
      const activeCloudStatus =
        latest.storageKind === 'dropbox'
          ? latest.dropboxStatus
          : latest.driveStatus;
      if (latest.storageKind === 'local') {
        showTemporarySyncNotice(t.settings.sync.localSavedImmediateNotice);
      } else if (latest.activeConflict) {
        showTemporarySyncNotice(t.settings.sync.conflictModalOpenedNotice);
      } else if (!activeCloudStatus.connected || !activeCloudStatus.isOnline) {
        showTemporarySyncNotice(t.settings.sync.offlineForcedSaveNotice);
      } else {
        showTemporarySyncNotice(t.settings.sync.syncCompletedNotice);
      }
    } finally {
      setIsSyncingManual(false);
    }
  };

  const handleClearOfflineCache = async () => {
    await clearOfflineCache();
    showTemporarySyncNotice(t.settings.sync.cacheClearedNotice);
  };

  return (
    <div
      style={{
        paddingTop: 'max(0.75rem, var(--safe-area-top))',
        paddingLeft: 'var(--safe-area-left)',
        paddingRight: 'var(--safe-area-right)',
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.settings.dialogAria}
        style={{
          paddingBottom: 'var(--safe-area-bottom)',
        }}
        className="flex max-h-[calc(var(--app-height,100dvh)-1rem)] w-full max-w-xl flex-col overflow-hidden rounded-t-xl border border-[var(--divider)] bg-[var(--surface-editor)] text-[var(--text-primary)] shadow-2xl sm:max-h-[90vh] sm:rounded-lg sm:!pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with Quick Language Selector */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--divider)] bg-[var(--surface-sheets)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              {t.settings.title}
            </h2>
            <p className="truncate text-xs text-[var(--text-muted)]">
              {t.settings.subtitle}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <div className="relative flex items-center">
              <Globe
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--accent)]"
                strokeWidth={1.6}
              />
              <select
                data-testid="header-language-select"
                aria-label={t.settings.language.selectAria}
                value={locale}
                style={dropdownSelectStyle}
                onChange={(e) =>
                  updateSettings({
                    language: e.target.value as LanguagePreference,
                  })
                }
                className="min-h-[36px] cursor-pointer appearance-none rounded-md border border-[var(--divider)] bg-[var(--surface-editor)] pl-7 pr-6 text-[11px] font-medium text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--accent)]"
              >
                <option value="ko" style={dropdownOptionStyle}>
                  한국어
                </option>
                <option value="en" style={dropdownOptionStyle}>
                  English
                </option>
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2 h-3 w-3 text-[var(--text-muted)]"
                strokeWidth={1.6}
              />
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              aria-label={t.settings.closeAria}
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--binder-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" strokeWidth={1.6} />
            </button>
          </div>
        </div>

        {/* 3 Segmented Folio-Style Tabs */}
        <div className="shrink-0 border-b border-[var(--divider)] bg-[var(--surface-sheets)] px-5 py-2.5">
          <div
            role="tablist"
            aria-label={t.settings.categoryTablistAria}
            className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--divider)] bg-[var(--surface-muted)] p-1"
          >
            {(
              [
                { id: 'theme', label: t.settings.tabs.theme },
                { id: 'writing', label: t.settings.tabs.writing },
                { id: 'sync', label: t.settings.tabs.sync },
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[36px] rounded-md px-2 text-xs font-medium transition-colors ${
                    selected
                      ? 'bg-[var(--surface-editor)] font-semibold text-[var(--accent)] shadow-sm ring-1 ring-[var(--divider-subtle)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Tab Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* ================================================================
              TAB 1: [테마 & 조판] (Step 6 Section 1.1)
             ================================================================ */}
          {activeTab === 'theme' && (
            <div className="space-y-6">
              {/* 1) Preset Dropdown + [새 프리셋으로 저장] / [현재 프리셋 삭제] */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="preset-select-dropdown"
                    className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]"
                  >
                    {t.settings.theme.presetHeading}
                  </label>
                  {isCustomPresetSelected && activePresetId && (
                    <button
                      type="button"
                      onClick={() => {
                        overwriteCustomPreset(activePresetId);
                        showTemporaryPresetFeedback(
                          t.settings.theme.presetOverwrittenNotice
                        );
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                    >
                      <Save className="h-3 w-3" />
                      <span>{t.settings.theme.overwritePresetButton}</span>
                    </button>
                  )}
                </div>

                <div className="relative">
                  <select
                    id="preset-select-dropdown"
                    aria-label={t.settings.theme.presetSelectAria}
                    value={activePresetId ?? '__custom_unsaved__'}
                    style={dropdownSelectStyle}
                    onChange={(e) => {
                      if (e.target.value !== '__custom_unsaved__') {
                        applyPreset(e.target.value);
                      }
                    }}
                    className="min-h-[44px] w-full appearance-none rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] pl-3.5 pr-9 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  >
                    {activePresetId === null && (
                      <option
                        value="__custom_unsaved__"
                        disabled
                        style={dropdownDisabledOptionStyle}
                      >
                        {t.settings.theme.customUnsavedOption}
                      </option>
                    )}
                    <optgroup
                      label={t.settings.theme.builtInGroupLabel}
                      style={dropdownOptionStyle}
                    >
                      {BUILTIN_PRESETS.map((preset) => (
                        <option
                          key={preset.id}
                          value={preset.id}
                          style={dropdownOptionStyle}
                        >
                          {preset.id === 'builtin-ulysses-light' ||
                          preset.id === 'light'
                            ? t.settings.theme.lightPresetName
                            : preset.id === 'builtin-ulysses-dark' ||
                                preset.id === 'dark'
                              ? t.settings.theme.darkPresetName
                              : preset.name}
                        </option>
                      ))}
                    </optgroup>
                    {customPresets.length > 0 && (
                      <optgroup
                        label={t.settings.theme.customGroupLabel}
                        style={dropdownOptionStyle}
                      >
                        {customPresets.map((preset) => (
                          <option
                            key={preset.id}
                            value={preset.id}
                            style={dropdownOptionStyle}
                          >
                            {t.settings.theme.customPresetMeta(
                              preset.name,
                              preset.config.fontSize,
                              preset.config.lineHeight
                            )}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                </div>

                <form
                  onSubmit={handleSaveNewPreset}
                  className="flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    type="text"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    placeholder={t.settings.theme.newPresetPlaceholder}
                    aria-label={t.settings.theme.newPresetAria}
                    className="select-text min-h-[44px] flex-1 rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] px-3.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 sm:flex-initial"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      <span>{t.settings.theme.saveAsNewPresetButton}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!isCustomPresetSelected}
                      onClick={handleDeleteCurrentPreset}
                      className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-medium text-rose-600 transition-opacity hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40 dark:text-rose-400 sm:flex-initial"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t.settings.theme.deleteCurrentPresetButton}</span>
                    </button>
                  </div>
                </form>

                {presetFeedback && (
                  <p className="text-[11px] font-medium text-[var(--accent)]">
                    {presetFeedback}
                  </p>
                )}
              </section>

              <div className="h-px bg-[var(--divider)]" />

              {/* 2) Custom Colors: Background, Text, Accent */}
              <section className="space-y-3">
                <div className="flex items-center gap-1.5">
                  <Palette className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {t.settings.theme.customColorsHeading}
                  </h3>
                </div>
                <div className="space-y-2.5">
                  <HexColorField
                    label={t.settings.theme.bgColorLabel}
                    value={activeConfig.backgroundColor}
                    onChange={(backgroundColor) =>
                      updateConfig({ backgroundColor })
                    }
                  />
                  <HexColorField
                    label={t.settings.theme.textColorLabel}
                    value={activeConfig.textColor}
                    onChange={(textColor) => updateConfig({ textColor })}
                  />
                  <HexColorField
                    label={t.settings.theme.accentColorLabel}
                    value={activeConfig.accentColor}
                    onChange={(accentColor) => updateConfig({ accentColor })}
                  />
                </div>
              </section>

              <div className="h-px bg-[var(--divider)]" />

              {/* 3) Font Selection: Locale-tailored 7 Built-in Fonts + Custom Font (.ttf, .otf) Loader */}
              <section className="space-y-2.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t.settings.theme.fontHeading}
                </label>

                <div
                  data-testid="builtin-font-grid"
                  className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
                >
                  {visibleBuiltInFonts.map((font) => {
                    const selected = activeConfig.fontId === font.id;
                    const displayFontName =
                      t.settings.theme.builtInFontNames[font.id] ?? font.name;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        data-font-id={font.id}
                        onClick={() => updateConfig({ fontId: font.id })}
                        style={{ fontFamily: font.cssFamily }}
                        className={`flex min-h-[44px] items-center justify-between rounded-lg px-3.5 text-left text-xs transition-all ${
                          selected
                            ? 'bg-[var(--accent)] font-semibold text-white'
                            : 'border border-[var(--divider)] bg-[var(--surface-sheets)] text-[var(--text-primary)] hover:bg-[var(--binder-hover)]'
                        }`}
                      >
                        <span className="truncate">{displayFontName}</span>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                {customFonts.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      {t.settings.theme.importedCustomFonts}
                    </p>
                    {customFonts.map((cFont) => {
                      const selected = activeConfig.fontId === cFont.id;
                      return (
                        <div key={cFont.id} className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateConfig({ fontId: cFont.id })}
                            style={{
                              fontFamily: `"${cFont.cssFamily}", sans-serif`,
                            }}
                            className={`flex min-h-[44px] flex-1 items-center justify-between rounded-lg px-3.5 text-left text-xs transition-all ${
                              selected
                                ? 'bg-[var(--accent)] font-semibold text-white'
                                : 'border border-[var(--divider)] bg-[var(--surface-sheets)] text-[var(--text-primary)] hover:bg-[var(--binder-hover)]'
                            }`}
                          >
                            <span className="truncate">
                              {cFont.name} ({cFont.fileName})
                            </span>
                            {selected && (
                              <Check className="h-3.5 w-3.5 shrink-0" />
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={t.settings.theme.deleteCustomFontAria(
                              cFont.name
                            )}
                            onClick={() => void deleteCustomFont(cFont.id)}
                            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-rose-500 hover:bg-rose-500/10"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <input
                  ref={fontFileInputRef}
                  type="file"
                  accept=".ttf,.otf,font/ttf,font/otf"
                  onChange={(e) => void handleFontFileSelected(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fontFileInputRef.current?.click()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--accent)]/50 bg-[var(--selection-bg)]/40 px-4 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--selection-bg)]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{t.settings.theme.importCustomFontButton}</span>
                </button>
                {fontUploadMessage && (
                  <p className="text-center text-[11px] text-[var(--accent)]">
                    {fontUploadMessage}
                  </p>
                )}
              </section>

              <div className="h-px bg-[var(--divider)]" />

              {/* 4) 5 Typography Sliders + Live Mini Preview */}
              <section className="space-y-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t.settings.theme.typographyHeading}
                </h3>

                <SliderField
                  label={t.settings.theme.fontSizeLabel}
                  displayValue={`${activeConfig.fontSize}px`}
                  min={12}
                  max={32}
                  step={1}
                  value={activeConfig.fontSize}
                  onChange={(fontSize) => updateConfig({ fontSize })}
                />

                <SliderField
                  label={t.settings.theme.lineHeightLabel}
                  displayValue={activeConfig.lineHeight.toFixed(2)}
                  min={1.2}
                  max={2.5}
                  step={0.05}
                  value={activeConfig.lineHeight}
                  onChange={(lineHeight) =>
                    updateConfig({
                      lineHeight: Math.round(lineHeight * 100) / 100,
                    })
                  }
                />

                <SliderField
                  label={t.settings.theme.paragraphSpacingLabel}
                  displayValue={`${activeConfig.paragraphSpacing}px`}
                  min={0}
                  max={40}
                  step={2}
                  value={activeConfig.paragraphSpacing}
                  onChange={(paragraphSpacing) =>
                    updateConfig({ paragraphSpacing })
                  }
                />

                <SliderField
                  label={t.settings.theme.textIndentLabel}
                  displayValue={`${activeConfig.textIndent.toFixed(1)}em`}
                  min={0}
                  max={3}
                  step={0.5}
                  value={activeConfig.textIndent}
                  onChange={(textIndent) => updateConfig({ textIndent })}
                />

                <SliderField
                  label={t.settings.theme.paddingXLabel}
                  displayValue={`${activeConfig.editorPaddingX}px`}
                  min={16}
                  max={120}
                  step={4}
                  value={activeConfig.editorPaddingX}
                  onChange={(editorPaddingX) =>
                    updateConfig({ editorPaddingX })
                  }
                />

                {/* Live Mini Typography & Color Preview */}
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">
                    {t.settings.theme.livePreviewLabel}
                  </p>
                  <div
                    data-testid="typography-mini-preview"
                    style={{
                      backgroundColor: activeConfig.backgroundColor,
                      color: activeConfig.textColor,
                      fontFamily: 'var(--editor-font-family)',
                      paddingLeft: `${Math.min(Math.round(activeConfig.editorPaddingX * 0.5), 48)}px`,
                      paddingRight: `${Math.min(Math.round(activeConfig.editorPaddingX * 0.5), 48)}px`,
                    }}
                    className="rounded-lg border border-[var(--divider)] py-4 transition-all"
                  >
                    <p
                      style={{
                        fontSize: `${Math.min(activeConfig.fontSize, 22)}px`,
                        lineHeight: activeConfig.lineHeight,
                        marginBottom: `${Math.min(activeConfig.paragraphSpacing, 24)}px`,
                        textIndent: `${activeConfig.textIndent}em`,
                      }}
                    >
                      {t.settings.theme.previewLine1}
                    </p>
                    <p
                      style={{
                        fontSize: `${Math.min(activeConfig.fontSize, 22)}px`,
                        lineHeight: activeConfig.lineHeight,
                        textIndent: `${activeConfig.textIndent}em`,
                      }}
                    >
                      {t.settings.theme.previewLine2Prefix}
                      <span
                        style={{
                          color: activeConfig.accentColor,
                          fontWeight: 600,
                        }}
                      >
                        {t.settings.theme.previewLine2Highlight}
                      </span>
                      {t.settings.theme.previewLine2Suffix}
                    </p>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* ================================================================
              TAB 2: [에디터 & 집필] (Step 6 Section 1.2)
             ================================================================ */}
          {activeTab === 'writing' && (
            <div className="space-y-6">
              {/* Language Settings (Korean / English) */}
              <LanguageSettingsSection
                language={settings.language}
                onChangeLanguage={(language) => updateSettings({ language })}
              />

              <div className="h-px bg-[var(--divider)]" />

              {/* Smart Punctuation */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t.settings.writing.smartInputHeading}
                </h3>
                <ToggleSwitchRow
                  icon={<Quote className="h-4 w-4" />}
                  title={t.settings.writing.smartPunctTitle}
                  description={t.settings.writing.smartPunctDesc}
                  checked={smartPunctuation}
                  onToggle={toggleSmartPunctuation}
                />
              </section>

              {/* Focus Modes */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t.settings.writing.immersiveHeading}
                </h3>
                <ToggleSwitchRow
                  icon={<AlignVerticalJustifyCenter className="h-4 w-4" />}
                  title={t.settings.writing.typewriterTitle}
                  description={t.settings.writing.typewriterDesc}
                  checked={typewriterMode}
                  onToggle={toggleTypewriterMode}
                />
                <ToggleSwitchRow
                  icon={<Eye className="h-4 w-4" />}
                  title={t.settings.writing.paragraphFocusTitle}
                  description={t.settings.writing.paragraphFocusDesc}
                  checked={paragraphFocus}
                  onToggle={toggleParagraphFocus}
                />
              </section>

              {/* Bottom Counter Display Mode (Radio Buttons) */}
              <section className="space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <Hash className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {t.settings.writing.counterHeading}
                  </h3>
                </div>

                <div
                  role="radiogroup"
                  aria-label={t.settings.writing.counterRadiogroupAria}
                  className="space-y-2"
                >
                  {counterRadioOptions.map((opt) => {
                    const selected = settings.counterMode === opt.id;
                    return (
                      <label
                        key={opt.id}
                        className={`flex min-h-[52px] cursor-pointer items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 transition-all ${
                          selected
                            ? 'border-[var(--accent)] bg-[var(--selection-bg)]'
                            : 'border-[var(--divider)] bg-[var(--surface-sheets)] hover:bg-[var(--binder-hover)]'
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <input
                            type="radio"
                            name="counter-mode"
                            value={opt.id}
                            checked={selected}
                            onChange={() =>
                              updateSettings({ counterMode: opt.id })
                            }
                            style={{ accentColor: 'var(--accent)' }}
                            className="h-4 w-4 cursor-pointer"
                          />
                          <span>
                            <span className="block text-xs font-semibold text-[var(--text-primary)]">
                              {opt.title}
                            </span>
                            <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                              {opt.desc}
                            </span>
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* ================================================================
              TAB 3: [동기화 & 계정] (Step 6 Section 1.3)
             ================================================================ */}
          {activeTab === 'sync' && (
            <div className="space-y-5">
              {/* 1) Connected Google Account Info + Logout / Account Switch */}
              <section className="space-y-3 rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--selection-bg)] text-[var(--accent)]">
                      <GoogleDriveLogoIcon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {driveStatus.connected
                          ? driveStatus.email ??
                            t.settings.sync.googleConnectedFallback
                          : t.settings.sync.noGoogleConnected}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {driveStatus.connected
                          ? t.settings.sync.oauthStatusConnected(
                              driveStatus.dirtyCount
                            )
                          : storageKind === 'local'
                            ? t.settings.sync.oauthStatusLocalMode
                            : t.settings.sync.oauthStatusDisconnected}
                      </p>
                    </div>
                  </div>
                </div>

                <div
                  className={`grid grid-cols-1 gap-2 ${
                    driveStatus.connected ? 'sm:grid-cols-2' : ''
                  }`}
                >
                  <button
                    type="button"
                    disabled={isOAuthPending}
                    onClick={() => void handleOneClickGoogleAccount()}
                    className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--surface-editor)] px-3 text-xs font-semibold text-[var(--text-primary)] ring-1 ring-[var(--divider)] transition-colors hover:bg-[var(--binder-hover)] disabled:opacity-60"
                  >
                    <GoogleDriveLogoIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {isOAuthPending && oauthPendingProvider === 'gdrive'
                        ? t.settings.sync.waitingBrowserAuth
                        : t.settings.sync.continueWithGoogle}
                    </span>
                  </button>

                  {driveStatus.connected && (
                    <button
                      type="button"
                      onClick={() => {
                        disconnectGoogleDrive();
                        showTemporarySyncNotice(t.settings.sync.loggedOutNotice);
                      }}
                      className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-rose-500/10 px-3 text-xs font-medium text-rose-600 ring-1 ring-rose-500/20 transition-colors hover:bg-rose-500/15 dark:text-rose-400"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>{t.common.logout}</span>
                    </button>
                  )}
                </div>

                {/* Dropbox Account Status & OAuth 2.0 (PKCE) Controls */}
                <div className="space-y-3 border-t border-[var(--divider)] pt-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)] text-[var(--accent)]">
                        <DropboxLogoIcon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {dropboxStatus.connected
                            ? dropboxStatus.email ??
                              t.settings.sync.dropboxConnectedFallback
                            : t.settings.sync.noDropboxConnected}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                          {dropboxStatus.connected
                            ? t.settings.sync.dropboxStatusConnected(
                                dropboxStatus.dirtyCount
                              )
                            : t.settings.sync.dropboxStatusDisconnected}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div
                    className={`grid grid-cols-1 gap-2 ${
                      dropboxStatus.connected ? 'sm:grid-cols-2' : ''
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isOAuthPending}
                      onClick={() => void handleOneClickDropboxAccount()}
                      className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--surface-editor)] px-3 text-xs font-semibold text-[var(--text-primary)] ring-1 ring-[var(--divider)] transition-colors hover:bg-[var(--binder-hover)] disabled:opacity-60"
                    >
                      <DropboxLogoIcon className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {isOAuthPending && oauthPendingProvider === 'dropbox'
                          ? t.settings.sync.waitingBrowserAuth
                          : t.settings.sync.continueWithDropbox}
                      </span>
                    </button>

                    {dropboxStatus.connected && (
                      <button
                        type="button"
                        onClick={() => {
                          disconnectDropbox();
                          showTemporarySyncNotice(
                            t.settings.sync.dropboxLoggedOutNotice
                          );
                        }}
                        className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-rose-500/10 px-3 text-xs font-medium text-rose-600 ring-1 ring-rose-500/20 transition-colors hover:bg-rose-500/15 dark:text-rose-400"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>{t.common.logout}</span>
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    setProjectExplorerOpen(true);
                  }}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--selection-bg)] px-4 text-xs font-semibold text-[var(--accent)] transition-opacity hover:opacity-90"
                >
                  <FolderSearch className="h-4 w-4" />
                  <span>{t.settings.sync.openExplorerSwitchButton}</span>
                </button>
              </section>

              {/* 2) Local Device .scriv Storage Section (Step 7 Section 4) */}
              <section className="space-y-2.5 rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] p-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--selection-bg)] text-[var(--accent)]">
                    <Smartphone className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {t.settings.sync.localSectionTitle}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                      {storageKind === 'local' && localProjectRoot
                        ? t.settings.sync.localOpenedPath(localProjectRoot)
                        : t.settings.sync.localSectionDesc}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePickLocalFolderFromSettings()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--surface-editor)] px-4 text-xs font-semibold text-[var(--accent)] ring-1 ring-[var(--divider)] transition-colors hover:bg-[var(--binder-hover)]"
                >
                  <FolderOpen className="h-4 w-4" />
                  <span>{t.settings.sync.openLocalFolderButton}</span>
                </button>
                {localPickerError && (
                  <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-[11px] font-medium leading-relaxed text-rose-600 dark:text-rose-400">
                    {localPickerError}
                  </p>
                )}
              </section>

              {/* 3) Auto-Save / Auto-Sync Settings + [지금 즉시 동기화] & [오프라인 캐시 초기화] */}
              <AutoSaveSettingsSection
                autoSaveEnabled={settings.autoSaveEnabled}
                autoSaveIntervalSec={settings.autoSaveIntervalSec}
                onUpdate={updateSettings}
              />

              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t.settings.sync.syncCacheHeading}
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={isSyncingManual}
                    onClick={() => void handleManualSyncNow()}
                    className="flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        isSyncingManual ||
                        driveStatus.syncState === 'syncing' ||
                        dropboxStatus.syncState === 'syncing'
                          ? 'animate-spin'
                          : ''
                      }`}
                    />
                    <span>{t.settings.sync.syncNowButton}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleClearOfflineCache()}
                    className="flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] px-4 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--binder-hover)]"
                  >
                    <DatabaseZap className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                    <span>{t.settings.sync.clearOfflineCacheButton}</span>
                  </button>
                </div>

                {syncActionNotice && (
                  <p className="rounded-lg bg-[var(--selection-bg)] px-3.5 py-2.5 text-[11px] font-medium leading-relaxed text-[var(--accent)]">
                    {syncActionNotice}
                  </p>
                )}
              </section>

              <div className="h-px bg-[var(--divider)]" />

              {/* Collapsible Raw (.scrivx / RTF) & Offline Diagnostic Tools */}
              <section className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setShowDevTools((v) => !v)}
                  className="flex min-h-[40px] w-full items-center justify-between rounded-lg px-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <span>{t.settings.sync.devToolsToggle}</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${
                      showDevTools ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showDevTools && (
                  <div className="space-y-3 rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] p-3.5">
                    <button
                      type="button"
                      onClick={() => setNetworkOnline(!driveStatus.isOnline)}
                      className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--surface-editor)] px-3 text-xs font-medium text-[var(--text-primary)] ring-1 ring-[var(--divider)] hover:bg-[var(--binder-hover)]"
                    >
                      {driveStatus.isOnline ? (
                        <>
                          <WifiOff className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                          <span>{t.settings.sync.switchOfflineButton}</span>
                        </>
                      ) : (
                        <>
                          <Wifi className="h-3.5 w-3.5 text-[var(--accent)]" />
                          <span>{t.settings.sync.restoreOnlineButton}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowRawInspector((v) => !v)}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-black/[0.04] text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-black/[0.08] dark:bg-white/[0.06]"
                    >
                      <FileCode2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>
                        {showRawInspector
                          ? t.settings.sync.closeRawInspector
                          : t.settings.sync.openRawInspector}
                      </span>
                    </button>

                    {showRawInspector && (
                      <div className="rounded-lg border border-[var(--divider)] bg-[var(--surface-library)] p-3">
                        <div className="mb-2 flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setInspectorTab('scrivx')}
                            className={`min-h-[36px] flex-1 rounded-lg px-2 text-[11px] font-medium ${
                              inspectorTab === 'scrivx'
                                ? 'bg-[var(--accent)] text-white'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {paths.scrivxPath}
                          </button>
                          <button
                            type="button"
                            onClick={() => setInspectorTab('rtf')}
                            className={`min-h-[36px] flex-1 truncate rounded-lg px-2 text-[11px] font-medium ${
                              inspectorTab === 'rtf'
                                ? 'bg-[var(--accent)] text-white'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {paths.contentRtfPath || 'content.rtf'}
                          </button>
                        </div>
                        <pre className="select-text max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--surface-editor)] p-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                          {inspectorTab === 'scrivx'
                            ? rawScrivxXml
                            : activeRawRtf ||
                              t.settings.sync.noSelectedTextSheet}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
