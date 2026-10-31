import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  AlignVerticalJustifyCenter,
  BookmarkPlus,
  Check,
  ChevronDown,
  Cloud,
  DatabaseZap,
  Eye,
  FileCode2,
  FolderOpen,
  FolderSearch,
  Hash,
  LogOut,
  Palette,
  Quote,
  RefreshCw,
  RotateCcw,
  Save,
  Smartphone,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useScrivStore } from '../store/useScrivStore';
import { GoogleDriveLogoIcon } from './LibraryPane';
import {
  BUILTIN_PRESETS,
  useThemeStudioStore,
} from '../store/useThemeStudioStore';
import { CounterMode } from '../types/scrivener';
import { BUILTIN_FONTS } from '../lib/fonts';
import { getScrivenerPaths } from '../lib/scrivener';
import { isValidHexColor, normalizeHexColor } from '../utils/themeCssVars';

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
        <label className="relative flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-[var(--divider)] bg-black/[0.03] dark:bg-white/[0.05]">
          <span
            className="h-6 w-6 rounded-lg border border-black/15 shadow-sm dark:border-white/20"
            style={{ backgroundColor: normalizeHexColor(value, '#000000') }}
          />
          <input
            type="color"
            value={normalizeHexColor(value, '#000000')}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            aria-label={`${label} 컬러 피커`}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <input
          type="text"
          value={draft}
          maxLength={7}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={() => setDraft(normalizeHexColor(draft, value))}
          aria-label={`${label} HEX 입력`}
          className="select-text min-h-[44px] w-24 rounded-xl bg-black/[0.04] px-3 font-mono text-xs uppercase text-[var(--text-primary)] outline-none ring-1 ring-transparent focus:ring-[var(--accent)] dark:bg-white/[0.06]"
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
      <span className="font-mono tabular-nums text-[var(--accent)]">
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
    className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border border-[var(--divider)] bg-black/[0.02] px-3.5 py-2.5 text-left transition-colors hover:bg-black/[0.04] dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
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
        checked ? 'bg-[var(--accent)]' : 'bg-black/15 dark:bg-white/20'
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

const COUNTER_RADIO_OPTIONS: {
  id: CounterMode;
  title: string;
  desc: string;
}[] = [
  {
    id: 'chars',
    title: '글자수 공백 포함',
    desc: '줄바꿈을 제외한 전체 문자 길이를 하단 카운터에 표시합니다.',
  },
  {
    id: 'charsNoSpace',
    title: '글자수 공백 미포함',
    desc: '모든 공백(\\s)을 제외한 순수 원고 문자 수를 표시합니다.',
  },
  {
    id: 'words',
    title: '단어수',
    desc: '공백 및 줄바꿈 기준으로 분리된 어절(단어) 개수를 표시합니다.',
  },
];

export type SettingsTabId = 'theme' | 'writing' | 'sync';

/**
 * Step 6 Section 1: Unified Ulysses-Style Settings Modal
 * Organizes all Theme/Typography, Writing Focus/Counter, and Cloud Sync/Account features
 * into 3 clean tabs: [테마 & 조판], [에디터 & 집필], [동기화 & 계정].
 */
export const SettingsModal: React.FC = () => {
  const isSettingsOpen = useScrivStore((s) => s.isSettingsOpen);
  const setSettingsOpen = useScrivStore((s) => s.setSettingsOpen);
  const setProjectExplorerOpen = useScrivStore((s) => s.setProjectExplorerOpen);
  const settings = useScrivStore((s) => s.settings);
  const updateSettings = useScrivStore((s) => s.updateSettings);
  const storageKind = useScrivStore((s) => s.storageKind);
  const localProjectRoot = useScrivStore((s) => s.localProjectRoot);
  const isOAuthPending = useScrivStore((s) => s.isOAuthPending);
  const driveStatus = useScrivStore((s) => s.driveStatus);
  const startOneClickGoogleLogin = useScrivStore(
    (s) => s.startOneClickGoogleLogin
  );
  const pickAndOpenLocalFolder = useScrivStore((s) => s.pickAndOpenLocalFolder);
  const connectDemoCloudDrive = useScrivStore((s) => s.connectDemoCloudDrive);
  const disconnectGoogleDrive = useScrivStore((s) => s.disconnectGoogleDrive);
  const syncNow = useScrivStore((s) => s.syncNow);
  const clearOfflineCache = useScrivStore((s) => s.clearOfflineCache);
  const setNetworkOnline = useScrivStore((s) => s.setNetworkOnline);
  const simulateRemoteConflictForDemo = useScrivStore(
    (s) => s.simulateRemoteConflictForDemo
  );
  const resetToMockProject = useScrivStore((s) => s.resetToMockProject);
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
  const [isSyncingManual, setIsSyncingManual] = useState(false);
  const [showDevTools, setShowDevTools] = useState(false);
  const [showRawInspector, setShowRawInspector] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'scrivx' | 'rtf'>('scrivx');

  const fontFileInputRef = useRef<HTMLInputElement>(null);

  if (!isSettingsOpen) return null;

  const isCustomPresetSelected = Boolean(
    activePresetId && customPresets.some((p) => p.id === activePresetId)
  );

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
      newPresetName.trim() || `사용자 프리셋 ${customPresets.length + 1}`;
    const created = saveCurrentAsNewPreset(label);
    setNewPresetName('');
    showTemporaryPresetFeedback(`'${created.name}' 프리셋으로 저장되었습니다.`);
  };

  const handleDeleteCurrentPreset = () => {
    if (!activePresetId || !isCustomPresetSelected) return;
    const target = customPresets.find((p) => p.id === activePresetId);
    deleteCustomPreset(activePresetId);
    showTemporaryPresetFeedback(
      `'${target?.name ?? '선택된 프리셋'}'이(가) 삭제되었습니다.`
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
      setFontUploadMessage(`'${meta.name}' 폰트가 불러와져 영구 저장되었습니다.`);
      setTimeout(() => setFontUploadMessage(null), 3000);
    } catch (err) {
      setFontUploadMessage(
        err instanceof Error ? err.message : '폰트 로드에 실패했습니다.'
      );
    }
  };

  const handleOneClickGoogleAccount = async () => {
    try {
      await startOneClickGoogleLogin();
      showTemporarySyncNotice(
        '시스템 기본 브라우저에서 Google 계정 승인을 진행해 주세요.'
      );
    } catch (err) {
      showTemporarySyncNotice(
        err instanceof Error
          ? err.message
          : 'Google OAuth 로그인 창을 열지 못했습니다.'
      );
    }
  };

  const handlePickLocalFolderFromSettings = async () => {
    try {
      const opened = await pickAndOpenLocalFolder();
      if (opened) {
        setSettingsOpen(false);
      }
    } catch (err) {
      showTemporarySyncNotice(
        err instanceof Error
          ? err.message
          : '로컬 .scriv 폴더를 열지 못했습니다.'
      );
    }
  };

  const handleManualSyncNow = async () => {
    setIsSyncingManual(true);
    try {
      await syncNow();
      const latest = useScrivStore.getState();
      if (latest.storageKind === 'local') {
        showTemporarySyncNotice(
          '내 기기 로컬 .scriv 폴더에 변경사항이 즉시 저장되었습니다.'
        );
      } else if (latest.activeConflict) {
        showTemporarySyncNotice(
          '동기화 충돌이 감지되어 보호 모달이 열렸습니다.'
        );
      } else if (!latest.driveStatus.connected || !latest.driveStatus.isOnline) {
        showTemporarySyncNotice(
          '오프라인 상태이므로 변경사항을 로컬 IndexedDB에 즉시 강제 저장했습니다.'
        );
      } else {
        showTemporarySyncNotice('지금 즉시 동기화가 완료되었습니다.');
      }
    } finally {
      setIsSyncingManual(false);
    }
  };

  const handleClearOfflineCache = async () => {
    await clearOfflineCache();
    showTemporarySyncNotice(
      '로컬 IndexedDB 오프라인 캐시 및 대기열이 초기화되었습니다.'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="환경설정"
        className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-t-2xl bg-[var(--surface-editor)] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--divider)] px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              환경설정
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              테마 & 조판 · 에디터 & 집필 · 동기화 & 계정
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="설정 닫기"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 3 Clean Ulysses-Style Tabs (Step 6 Section 1) */}
        <div
          role="tablist"
          aria-label="환경설정 카테고리"
          className="grid shrink-0 grid-cols-3 gap-1.5 border-b border-[var(--divider)] px-4 py-2.5"
        >
          {(
            [
              { id: 'theme', label: '테마 & 조판' },
              { id: 'writing', label: '에디터 & 집필' },
              { id: 'sync', label: '동기화 & 계정' },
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
                className={`min-h-[44px] rounded-xl px-2 text-xs font-medium transition-colors ${
                  selected
                    ? 'bg-[var(--selection-bg)] font-semibold text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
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
                    테마 프리셋
                  </label>
                  {isCustomPresetSelected && activePresetId && (
                    <button
                      type="button"
                      onClick={() => {
                        overwriteCustomPreset(activePresetId);
                        showTemporaryPresetFeedback(
                          '현재 프리셋에 변경사항을 덮어썼습니다.'
                        );
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                    >
                      <Save className="h-3 w-3" />
                      <span>현재 프리셋 덮어쓰기</span>
                    </button>
                  )}
                </div>

                <div className="relative">
                  <select
                    id="preset-select-dropdown"
                    aria-label="프리셋 선택"
                    value={activePresetId ?? '__custom_unsaved__'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom_unsaved__') {
                        applyPreset(e.target.value);
                      }
                    }}
                    className="min-h-[44px] w-full appearance-none rounded-xl border border-[var(--divider)] bg-black/[0.03] pl-3.5 pr-9 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent)] dark:bg-white/[0.05]"
                  >
                    {activePresetId === null && (
                      <option value="__custom_unsaved__" disabled>
                        사용자 조정 중 (미저장 상태)
                      </option>
                    )}
                    <optgroup label="기본 테마">
                      {BUILTIN_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.id === 'light'
                            ? '라이트 테마 (Ulysses Pure Light)'
                            : preset.id === 'dark'
                              ? '다크 테마 (Midnight Focus)'
                              : preset.name}
                        </option>
                      ))}
                    </optgroup>
                    {customPresets.length > 0 && (
                      <optgroup label="사용자 저장 프리셋">
                        {customPresets.map((preset) => (
                          <option key={preset.id} value={preset.id}>
                            {preset.name} ({preset.config.fontSize}px · 줄간격{' '}
                            {preset.config.lineHeight})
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
                    placeholder="새 프리셋 이름 (예: 새벽 집필용 리디바탕)"
                    aria-label="새 프리셋 이름"
                    className="select-text min-h-[44px] flex-1 rounded-xl bg-black/[0.04] px-3.5 text-xs text-[var(--text-primary)] outline-none ring-1 ring-transparent focus:ring-[var(--accent)] dark:bg-white/[0.06]"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 sm:flex-initial"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      <span>새 프리셋으로 저장</span>
                    </button>
                    <button
                      type="button"
                      disabled={!isCustomPresetSelected}
                      onClick={handleDeleteCurrentPreset}
                      className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-medium text-rose-600 transition-opacity hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40 dark:text-rose-400 sm:flex-initial"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>현재 프리셋 삭제</span>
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
                    색상 커스텀
                  </h3>
                </div>
                <div className="space-y-2.5">
                  <HexColorField
                    label="배경색"
                    value={activeConfig.backgroundColor}
                    onChange={(backgroundColor) =>
                      updateConfig({ backgroundColor })
                    }
                  />
                  <HexColorField
                    label="글자색"
                    value={activeConfig.textColor}
                    onChange={(textColor) => updateConfig({ textColor })}
                  />
                  <HexColorField
                    label="강조색"
                    value={activeConfig.accentColor}
                    onChange={(accentColor) => updateConfig({ accentColor })}
                  />
                </div>
              </section>

              <div className="h-px bg-[var(--divider)]" />

              {/* 3) Font Selection: 7 Built-in Fonts + Custom Font (.ttf, .otf) Loader */}
              <section className="space-y-2.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  폰트 선택 (내장 7종 + 커스텀 폰트)
                </label>

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {BUILTIN_FONTS.map((font) => {
                    const selected = activeConfig.fontId === font.id;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        onClick={() => updateConfig({ fontId: font.id })}
                        style={{ fontFamily: font.cssFamily }}
                        className={`flex min-h-[44px] items-center justify-between rounded-xl px-3.5 text-left text-xs transition-all ${
                          selected
                            ? 'bg-[var(--accent)] font-semibold text-white'
                            : 'bg-black/[0.04] text-[var(--text-primary)] hover:bg-black/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1]'
                        }`}
                      >
                        <span className="truncate">{font.name}</span>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                {customFonts.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      불러온 커스텀 폰트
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
                            className={`flex min-h-[44px] flex-1 items-center justify-between rounded-xl px-3.5 text-left text-xs transition-all ${
                              selected
                                ? 'bg-[var(--accent)] font-semibold text-white'
                                : 'bg-black/[0.04] text-[var(--text-primary)] hover:bg-black/[0.08] dark:bg-white/[0.06]'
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
                            aria-label={`${cFont.name} 커스텀 폰트 삭제`}
                            onClick={() => void deleteCustomFont(cFont.id)}
                            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-rose-500 hover:bg-rose-500/10"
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
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--accent)]/50 bg-[var(--selection-bg)]/40 px-4 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--selection-bg)]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>+ 커스텀 폰트(.ttf, .otf) 불러오기</span>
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
                  조판 세부 조절
                </h3>

                <SliderField
                  label="글자 크기"
                  displayValue={`${activeConfig.fontSize}px`}
                  min={12}
                  max={32}
                  step={1}
                  value={activeConfig.fontSize}
                  onChange={(fontSize) => updateConfig({ fontSize })}
                />

                <SliderField
                  label="줄간격"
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
                  label="문단 간격"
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
                  label="문단 첫 줄 들여쓰기"
                  displayValue={`${activeConfig.textIndent.toFixed(1)}em`}
                  min={0}
                  max={3}
                  step={0.5}
                  value={activeConfig.textIndent}
                  onChange={(textIndent) => updateConfig({ textIndent })}
                />

                <SliderField
                  label="좌우 여백"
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
                    실시간 조판 미니 프리뷰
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
                    className="rounded-xl border border-[var(--divider)] py-4 transition-all"
                  >
                    <p
                      style={{
                        fontSize: `${Math.min(activeConfig.fontSize, 22)}px`,
                        lineHeight: activeConfig.lineHeight,
                        marginBottom: `${Math.min(activeConfig.paragraphSpacing, 24)}px`,
                        textIndent: `${activeConfig.textIndent}em`,
                      }}
                    >
                      빛으로 읽는 문장과 손끝으로 넘기는 문장은 기억되는 속도가
                      다르니까요.
                    </p>
                    <p
                      style={{
                        fontSize: `${Math.min(activeConfig.fontSize, 22)}px`,
                        lineHeight: activeConfig.lineHeight,
                        textIndent: `${activeConfig.textIndent}em`,
                      }}
                    >
                      창밖으로는{' '}
                      <span
                        style={{
                          color: activeConfig.accentColor,
                          fontWeight: 600,
                        }}
                      >
                        푸른 성운의 잔광
                      </span>
                      이 조용히 번져 가고 있었다.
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
              {/* Smart Punctuation */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  스마트 입력 보조
                </h3>
                <ToggleSwitchRow
                  icon={<Quote className="h-4 w-4" />}
                  title="스마트 구두점 자동 변환"
                  description="... -> …, -- -> ―, 따옴표 자동 변환"
                  checked={smartPunctuation}
                  onToggle={toggleSmartPunctuation}
                />
              </section>

              {/* Focus Modes */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  몰입형 집필 모드
                </h3>
                <ToggleSwitchRow
                  icon={<AlignVerticalJustifyCenter className="h-4 w-4" />}
                  title="타자기 스크롤 모드"
                  description="현재 타이핑 중인 줄을 뷰포트 수직 정중앙에 부드럽게 고정합니다."
                  checked={typewriterMode}
                  onToggle={toggleTypewriterMode}
                />
                <ToggleSwitchRow
                  icon={<Eye className="h-4 w-4" />}
                  title="문단 포커스 모드"
                  description="작성 중인 현재 문단만 100% 선명하게 강조하고 나머지 문단은 흐리게 표시합니다."
                  checked={paragraphFocus}
                  onToggle={toggleParagraphFocus}
                />
              </section>

              {/* Bottom Counter Display Mode (Radio Buttons) */}
              <section className="space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <Hash className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    하단 카운터 표시 방식
                  </h3>
                </div>

                <div
                  role="radiogroup"
                  aria-label="하단 카운터 표시 방식 선택"
                  className="space-y-2"
                >
                  {COUNTER_RADIO_OPTIONS.map((opt) => {
                    const selected = settings.counterMode === opt.id;
                    return (
                      <label
                        key={opt.id}
                        className={`flex min-h-[52px] cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-all ${
                          selected
                            ? 'border-[var(--accent)] bg-[var(--selection-bg)]'
                            : 'border-[var(--divider)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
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
              <section className="space-y-3 rounded-xl border border-[var(--divider)] bg-black/[0.02] p-4 dark:bg-white/[0.03]">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--selection-bg)] text-[var(--accent)]">
                      <GoogleDriveLogoIcon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {driveStatus.connected
                          ? driveStatus.email ?? 'Google 계정 연결됨'
                          : '연결된 Google 계정 없음'}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {driveStatus.connected
                          ? `${
                              driveStatus.mode === 'oauth'
                                ? 'Google Drive OAuth 2.0 (PKCE) 연결됨'
                                : '데모 클라우드 시뮬레이터 연결됨'
                            } · 대기 중인 변경 ${driveStatus.dirtyCount}건`
                          : storageKind === 'local'
                            ? '현재 내 기기 로컬 .scriv 직접 저장 모드로 작업 중'
                            : 'IndexedDB 로컬 전용 오프라인 모드'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={isOAuthPending}
                    onClick={() => void handleOneClickGoogleAccount()}
                    className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[var(--surface-editor)] px-3 text-xs font-semibold text-[var(--text-primary)] ring-1 ring-[var(--divider)] transition-colors hover:bg-black/[0.03] disabled:opacity-60"
                  >
                    <GoogleDriveLogoIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {isOAuthPending
                        ? '브라우저 승인 대기 중...'
                        : 'Google 계정으로 계속하기'}
                    </span>
                  </button>

                  {driveStatus.connected ? (
                    <button
                      type="button"
                      onClick={() => {
                        disconnectGoogleDrive();
                        showTemporarySyncNotice(
                          'Google Drive 연결이 로그아웃되었습니다.'
                        );
                      }}
                      className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-rose-500/10 px-3 text-xs font-medium text-rose-600 ring-1 ring-rose-500/20 transition-colors hover:bg-rose-500/15 dark:text-rose-400"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>로그아웃</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        void connectDemoCloudDrive();
                        showTemporarySyncNotice('데모 클라우드에 다시 연결했습니다.');
                      }}
                      className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[var(--selection-bg)] px-3 text-xs font-semibold text-[var(--accent)]"
                    >
                      <Cloud className="h-3.5 w-3.5" />
                      <span>데모 클라우드 연결</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    setProjectExplorerOpen(true);
                  }}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--selection-bg)] px-4 text-xs font-semibold text-[var(--accent)] transition-opacity hover:opacity-90"
                >
                  <FolderSearch className="h-4 w-4" />
                  <span>Scrivener 프로젝트 열기 · 저장소 전환</span>
                </button>
              </section>

              {/* 2) Local Device .scriv Storage Section (Step 7 Section 4) */}
              <section className="space-y-2.5 rounded-xl border border-[var(--divider)] bg-black/[0.02] p-4 dark:bg-white/[0.03]">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--selection-bg)] text-[var(--accent)]">
                    <Smartphone className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      내 기기(로컬) .scriv 폴더 직접 연동
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                      {storageKind === 'local' && localProjectRoot
                        ? `열린 경로: ${localProjectRoot}`
                        : '로그인 없이 기기 내부 저장소의 .scriv 폴더를 직접 열고 실시간 반영합니다.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePickLocalFolderFromSettings()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--surface-editor)] px-4 text-xs font-semibold text-[var(--accent)] ring-1 ring-[var(--divider)] transition-colors hover:bg-black/[0.03]"
                >
                  <FolderOpen className="h-4 w-4" />
                  <span>+ 기기에서 .scriv 폴더 열기</span>
                </button>
              </section>

              {/* 2) [지금 즉시 동기화] & [오프라인 캐시 초기화] Buttons */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  동기화 및 로컬 캐시 제어
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={isSyncingManual}
                    onClick={() => void handleManualSyncNow()}
                    className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        isSyncingManual || driveStatus.syncState === 'syncing'
                          ? 'animate-spin'
                          : ''
                      }`}
                    />
                    <span>지금 즉시 동기화</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleClearOfflineCache()}
                    className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[var(--divider)] bg-black/[0.03] px-4 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-black/[0.06] dark:bg-white/[0.05]"
                  >
                    <DatabaseZap className="h-3.5 w-3.5 text-amber-500" />
                    <span>오프라인 캐시 초기화</span>
                  </button>
                </div>

                {syncActionNotice && (
                  <p className="rounded-xl bg-[var(--selection-bg)] px-3.5 py-2.5 text-[11px] font-medium leading-relaxed text-[var(--accent)]">
                    {syncActionNotice}
                  </p>
                )}
              </section>

              <div className="h-px bg-[var(--divider)]" />

              {/* Collapsible Verification & Diagnostic Tools */}
              <section className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setShowDevTools((v) => !v)}
                  className="flex min-h-[40px] w-full items-center justify-between rounded-xl px-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <span>오프라인 · Sync Guard 충돌 시뮬레이션 및 원문 검증 도구</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${
                      showDevTools ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showDevTools && (
                  <div className="space-y-3 rounded-xl border border-[var(--divider)] bg-black/[0.02] p-3.5 dark:bg-white/[0.03]">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setNetworkOnline(!driveStatus.isOnline)}
                        className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[var(--surface-editor)] px-3 text-xs font-medium text-[var(--text-primary)] ring-1 ring-[var(--divider)] hover:bg-black/[0.03]"
                      >
                        {driveStatus.isOnline ? (
                          <>
                            <WifiOff className="h-3.5 w-3.5 text-amber-500" />
                            <span>오프라인 상태 전환</span>
                          </>
                        ) : (
                          <>
                            <Wifi className="h-3.5 w-3.5 text-emerald-500" />
                            <span>온라인 복구 (대기열 전송)</span>
                          </>
                        )}
                      </button>

                      {driveStatus.mode === 'demo' && (
                        <button
                          type="button"
                          onClick={() => {
                            const title = simulateRemoteConflictForDemo('sheet');
                            if (title) {
                              showTemporarySyncNotice(
                                `'${title}'의 클라우드 수정 시간을 갱신했습니다. 본문을 수정하면 3초 뒤 [동기화 충돌 감지] 모달이 열립니다.`
                              );
                            }
                          }}
                          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-amber-500/10 px-3 text-xs font-medium text-amber-700 ring-1 ring-amber-500/30 hover:bg-amber-500/15 dark:text-amber-300"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>원격 PC 수정 시뮬레이션</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowRawInspector((v) => !v)}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-black/[0.04] text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-black/[0.08] dark:bg-white/[0.06]"
                    >
                      <FileCode2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>
                        {showRawInspector
                          ? 'Scrivener 3 원문(.scrivx / RTF) 닫기'
                          : 'Scrivener 3 실시간 원문(.scrivx / RTF) 확인'}
                      </span>
                    </button>

                    {showRawInspector && (
                      <div className="rounded-xl border border-[var(--divider)] bg-[var(--surface-library)] p-3">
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
                        <pre className="select-text max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--surface-editor)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
                          {inspectorTab === 'scrivx'
                            ? rawScrivxXml
                            : activeRawRtf || '(선택된 텍스트 시트가 없습니다)'}
                        </pre>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        void resetToMockProject();
                        setSettingsOpen(false);
                      }}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-black/[0.04] text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.08] dark:bg-white/[0.06]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>기본 더미 Scrivener 프로젝트로 초기화</span>
                    </button>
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
