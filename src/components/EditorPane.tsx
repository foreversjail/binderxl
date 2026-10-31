import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EditorView } from '@codemirror/view';
import {
  AlertTriangle,
  AlignVerticalJustifyCenter,
  Check,
  Cloud,
  CloudOff,
  Eye,
  FilePlus2,
  FolderSearch,
  PanelLeft,
  Pin,
  Quote,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';
import { useScrivStore } from '../store/useScrivStore';
import { useThemeStudioStore } from '../store/useThemeStudioStore';
import { CounterMode } from '../types/scrivener';
import { computeSmartPunctuationEdit } from '../lib/editor/smartPunctuation';
import {
  findItemByUuid,
  formatCounter,
  isInsideTrash,
} from '../utils/treeUtils';
import {
  PlainTextProseEditor,
  PlainTextProseEditorHandle,
} from './PlainTextProseEditor';
import { QuickReferenceCard } from './QuickReferenceCard';

const COUNTER_MODE_OPTIONS: { id: CounterMode; label: string }[] = [
  { id: 'chars', label: '글자수 (공백 포함)' },
  { id: 'charsNoSpace', label: '글자수 (공백 미포함)' },
  { id: 'words', label: '단어수 (Word Count)' },
];

export const EditorPane: React.FC = () => {
  const binder = useScrivStore((s) => s.binder);
  const documents = useScrivStore((s) => s.documents);
  const selectedFolderId = useScrivStore((s) => s.selectedFolderId);
  const selectedSheetId = useScrivStore((s) => s.selectedSheetId);
  const storageKind = useScrivStore((s) => s.storageKind);
  const localProjectRoot = useScrivStore((s) => s.localProjectRoot);
  const driveMapping = useScrivStore((s) => s.driveMapping);
  const driveStatus = useScrivStore((s) => s.driveStatus);
  const settings = useScrivStore((s) => s.settings);
  const flushSyncQueue = useScrivStore((s) => s.flushSyncQueue);

  const activeConfig = useThemeStudioStore((s) => s.activeConfig);
  const smartPunctuation = useThemeStudioStore((s) => s.smartPunctuation);
  const typewriterMode = useThemeStudioStore((s) => s.typewriterMode);
  const paragraphFocus = useThemeStudioStore((s) => s.paragraphFocus);
  const toggleSmartPunctuation = useThemeStudioStore(
    (s) => s.toggleSmartPunctuation
  );
  const toggleTypewriterMode = useThemeStudioStore(
    (s) => s.toggleTypewriterMode
  );
  const toggleParagraphFocus = useThemeStudioStore(
    (s) => s.toggleParagraphFocus
  );

  const isDistractionFree = useScrivStore((s) => s.isDistractionFree);
  const setDistractionFree = useScrivStore((s) => s.setDistractionFree);
  const isInspectorOpen = useScrivStore((s) => s.isInspectorOpen);
  const toggleInspector = useScrivStore((s) => s.toggleInspector);
  const setInspectorOpen = useScrivStore((s) => s.setInspectorOpen);
  const setSettingsOpen = useScrivStore((s) => s.setSettingsOpen);
  const setProjectExplorerOpen = useScrivStore((s) => s.setProjectExplorerOpen);

  const setMobilePane = useScrivStore((s) => s.setMobilePane);
  const toggleSidebarFromEditor = useScrivStore(
    (s) => s.toggleSidebarFromEditor
  );
  const renameBinderItem = useScrivStore((s) => s.renameBinderItem);
  const updateSheetContent = useScrivStore((s) => s.updateSheetContent);
  const updateSheetSynopsis = useScrivStore((s) => s.updateSheetSynopsis);
  const updateSheetNotes = useScrivStore((s) => s.updateSheetNotes);
  const addTextSheet = useScrivStore((s) => s.addTextSheet);
  const updateSettings = useScrivStore((s) => s.updateSettings);
  const cycleCounterMode = useScrivStore((s) => s.cycleCounterMode);

  const [showSyncToast, setShowSyncToast] = useState(false);
  const [isQuickMenuOpen, setIsQuickMenuOpen] = useState(false);
  const [isProseFocused, setIsProseFocused] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const proseEditorRef = useRef<PlainTextProseEditorHandle>(null);
  const lastScrollTopRef = useRef(0);
  const programmaticScrollUntilRef = useRef(0);
  const typewriterRafRef = useRef<number | null>(null);

  const activeSheet = findItemByUuid(binder, selectedSheetId);
  const activeDoc = selectedSheetId ? documents[selectedSheetId] : undefined;
  const hasOpenProject = Boolean(
    driveMapping || (storageKind === 'local' && localProjectRoot)
  );

  const layoutMeasureKey = `${activeConfig.fontId}|${activeConfig.fontSize}|${activeConfig.lineHeight}|${activeConfig.paragraphSpacing}|${activeConfig.textIndent}|${activeConfig.editorPaddingX}`;

  /**
   * Typewriter Scrolling (direction/4.md Section 3.1):
   * Calculates the active caret line's Y coordinate and smoothly scrolls the
   * editor container so the caret line stays vertically centered in the visible
   * viewport (excluding mobile virtual keyboard height when open).
   */
  const centerCaretInVisibleViewport = useCallback(
    (view: EditorView | null, behavior: ScrollBehavior = 'smooth') => {
      const container = scrollContainerRef.current;
      if (!container || !view) return;

      const head = view.state.selection.main.head;
      const coords = view.coordsAtPos(head);
      if (!coords) return;

      const containerRect = container.getBoundingClientRect();
      const vv = typeof window !== 'undefined' ? window.visualViewport : null;
      const vvTop = vv ? vv.offsetTop : 0;
      const vvBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;

      const visibleTop = Math.max(containerRect.top, vvTop);
      const visibleBottom = Math.min(containerRect.bottom, vvBottom);
      if (visibleBottom <= visibleTop) return;

      const targetCenterY = (visibleTop + visibleBottom) / 2;
      const caretCenterY = (coords.top + coords.bottom) / 2;
      const deltaY = caretCenterY - targetCenterY;

      if (Math.abs(deltaY) < 2) return;

      programmaticScrollUntilRef.current = Date.now() + 450;
      const nextScrollTop = Math.max(0, container.scrollTop + deltaY);
      container.scrollTo({
        top: nextScrollTop,
        behavior,
      });
    },
    []
  );

  const scheduleTypewriterScroll = useCallback(
    (view: EditorView | null, behavior: ScrollBehavior = 'smooth') => {
      if (typewriterRafRef.current !== null) {
        cancelAnimationFrame(typewriterRafRef.current);
      }
      typewriterRafRef.current = requestAnimationFrame(() => {
        typewriterRafRef.current = null;
        centerCaretInVisibleViewport(view, behavior);
      });
    },
    [centerCaretInVisibleViewport]
  );

  useEffect(() => {
    return () => {
      if (typewriterRafRef.current !== null) {
        cancelAnimationFrame(typewriterRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
      lastScrollTopRef.current = 0;
    }
  }, [selectedSheetId]);

  // Re-center immediately when Typewriter Mode is enabled or mobile virtual keyboard resizes
  useEffect(() => {
    if (!typewriterMode) return;

    const view = proseEditorRef.current?.getView() ?? null;
    if (view && view.hasFocus) {
      scheduleTypewriterScroll(view, 'smooth');
    }

    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const handleViewportResize = () => {
      const currentView = proseEditorRef.current?.getView() ?? null;
      if (currentView && currentView.hasFocus) {
        scheduleTypewriterScroll(currentView, 'smooth');
      }
    };

    if (vv) {
      vv.addEventListener('resize', handleViewportResize);
    }
    window.addEventListener('resize', handleViewportResize);

    return () => {
      if (vv) {
        vv.removeEventListener('resize', handleViewportResize);
      }
      window.removeEventListener('resize', handleViewportResize);
    };
  }, [typewriterMode, scheduleTypewriterScroll]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const currentTop = e.currentTarget.scrollTop;
    if (Date.now() < programmaticScrollUntilRef.current) {
      lastScrollTopRef.current = currentTop;
      return;
    }
    if (isDistractionFree && currentTop < lastScrollTopRef.current - 6) {
      setDistractionFree(false);
    }
    lastScrollTopRef.current = currentTop;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (isDistractionFree && e.deltaY < -4) {
      setDistractionFree(false);
    }
  };

  const handleScreenTouchOrPointer = () => {
    if (isDistractionFree) {
      setDistractionFree(false);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isDistractionFree && e.clientY < 64) {
      setDistractionFree(false);
    }
  };

  const handleSidebarButtonClick = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setMobilePane('sheets');
    } else {
      toggleSidebarFromEditor();
    }
  };

  const handleTitleBeforeInput = (e: React.FormEvent<HTMLInputElement>) => {
    if (!smartPunctuation || !activeSheet) return;
    const native = e.nativeEvent as InputEvent;
    if (!native.data || native.isComposing) return;

    const el = e.currentTarget;
    const currentVal = activeSheet.title;
    const from = el.selectionStart ?? currentVal.length;
    const to = el.selectionEnd ?? from;
    const edit = computeSmartPunctuationEdit(currentVal, from, to, native.data);
    if (!edit) return;

    e.preventDefault();
    const nextTitle =
      currentVal.slice(0, edit.from) + edit.insert + currentVal.slice(edit.to);
    setDistractionFree(true);
    renameBinderItem(activeSheet.uuid, nextTitle, true);

    const nextCaret = edit.from + edit.insert.length;
    requestAnimationFrame(() => {
      el.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const hasNotesOrSynopsis = Boolean(
    activeDoc?.synopsis.trim() || activeDoc?.notes.trim()
  );

  const hasActiveFocusFeature = typewriterMode || paragraphFocus;

  /**
   * Step 5 Section 2.2: Intuitive Sync Status Icon
   * (온라인 동기화 완료 / 오프라인 작업 중 / 동기화 진행 중 / 충돌 감지)
   */
  const renderSyncIcon = () => {
    if (storageKind === 'local') {
      return (
        <span className="relative inline-flex items-center justify-center">
          <Smartphone className="h-[18px] w-[18px] text-[var(--text-secondary)]" />
          <Check className="absolute -bottom-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-[var(--editor-bg)] text-emerald-500" />
        </span>
      );
    }

    if (driveStatus.syncState === 'conflict') {
      return <AlertTriangle className="h-[18px] w-[18px] text-amber-500" />;
    }

    if (!driveStatus.connected || !driveStatus.isOnline) {
      return (
        <span className="relative inline-flex items-center justify-center">
          <CloudOff className="h-[18px] w-[18px] text-[var(--text-muted)]" />
          {driveStatus.dirtyCount > 0 && (
            <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-amber-500" />
          )}
        </span>
      );
    }

    if (driveStatus.syncState === 'syncing') {
      return (
        <RefreshCw className="h-[17px] w-[17px] animate-spin text-[var(--accent)]" />
      );
    }

    if (driveStatus.syncState === 'pending' || driveStatus.dirtyCount > 0) {
      return (
        <span className="relative inline-flex items-center justify-center">
          <Cloud className="h-[18px] w-[18px] text-[var(--text-secondary)]" />
          <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-amber-500" />
        </span>
      );
    }

    if (driveStatus.syncState === 'error') {
      return <AlertTriangle className="h-[18px] w-[18px] text-rose-500" />;
    }

    return (
      <span className="relative inline-flex items-center justify-center">
        <Cloud className="h-[18px] w-[18px] text-[var(--text-secondary)]" />
        <Check className="absolute -bottom-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-[var(--editor-bg)] text-emerald-500" />
      </span>
    );
  };

  const getSyncStatusLabel = () => {
    if (storageKind === 'local') {
      return '내 기기 로컬 폴더 실시간 저장 중 · .scrivx 및 RTF 직접 반영됨';
    }
    if (driveStatus.syncState === 'conflict') {
      return '동기화 충돌 감지됨 · 보호 모달에서 해결 방식을 선택하세요';
    }
    if (!driveStatus.connected && !driveMapping) {
      return '열린 클라우드 프로젝트 없음 · 프로젝트를 열어 작업을 시작하세요';
    }
    if (!driveStatus.connected || !driveStatus.isOnline) {
      return driveStatus.dirtyCount > 0
        ? `오프라인 작업 중 · 변경 ${driveStatus.dirtyCount}건 IndexedDB 대기열 보관됨`
        : '오프라인 작업 중 · IndexedDB 로컬 우선 모드';
    }
    if (driveStatus.syncState === 'syncing') {
      return '동기화 진행 중... (Google Drive 업로드)';
    }
    if (driveStatus.syncState === 'pending' || driveStatus.dirtyCount > 0) {
      return `변경사항 ${driveStatus.dirtyCount}건 대기 중 · 3초 디바운스 후 자동 동기화`;
    }
    if (driveStatus.syncState === 'error') {
      return driveStatus.errorMessage || '동기화 오류 발생 · 클릭하여 재시도';
    }
    return '온라인 동기화 완료 · 모든 원고가 안전하게 저장됨';
  };

  return (
    <main
      onTouchStart={handleScreenTouchOrPointer}
      onMouseMove={handleMouseMove}
      onWheel={handleWheel}
      style={{
        backgroundColor: 'var(--editor-bg)',
        color: 'var(--editor-text)',
      }}
      className="relative flex h-full w-full flex-col transition-colors duration-150"
    >
      {/* Minimal Top Header (Fades out smoothly on typing in Distraction-free Mode) */}
      <header
        className={`z-20 flex h-14 shrink-0 items-center justify-between px-3 transition-all duration-500 ease-out sm:px-5 ${
          isDistractionFree
            ? 'pointer-events-none -translate-y-2 opacity-0'
            : 'translate-y-0 opacity-100'
        }`}
      >
        {/* Left: Sidebar Toggle Button (44x44px minimum touch target) */}
        <button
          type="button"
          onClick={handleSidebarButtonClick}
          aria-label="사이드바 전환"
          title="사이드바 토글"
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]"
        >
          <PanelLeft className="h-[19px] w-[19px]" />
        </button>

        {/* Right: [Writing Focus Quick Toggle], [Synopsis/Notes Pin Icon], [Sync Status Icon] */}
        <div className="flex items-center gap-1">
          {/* Quick Writing Focus Toggle Menu Button */}
          <button
            type="button"
            onClick={() => setIsQuickMenuOpen((prev) => !prev)}
            aria-label="집필 집중 모드 빠른 토글"
            title="타자기 모드 · 문단 포커스 · 스마트 구두점 빠른 설정"
            className={`relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors ${
              isQuickMenuOpen || hasActiveFocusFeature
                ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]'
            }`}
          >
            <SlidersHorizontal className="h-[18px] w-[18px]" />
            {hasActiveFocusFeature && !isQuickMenuOpen && (
              <span className="absolute right-2.5 top-2.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            )}
          </button>

          {/* Synopsis & Document Notes Floating Card Pin Button */}
          <button
            type="button"
            disabled={!activeSheet}
            onClick={() => {
              setIsQuickMenuOpen(false);
              toggleInspector();
            }}
            aria-label="시놉시스 및 문서 노트"
            title="시놉시스 & 문서 노트 플로팅 카드"
            className={`relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors disabled:opacity-35 ${
              isInspectorOpen
                ? 'bg-[var(--selection-bg)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]'
            }`}
          >
            <Pin className="h-[18px] w-[18px]" />
            {hasNotesOrSynopsis && !isInspectorOpen && (
              <span className="absolute right-2.5 top-2.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setIsQuickMenuOpen(false);
              if (
                driveStatus.connected &&
                driveStatus.isOnline &&
                driveStatus.dirtyCount > 0
              ) {
                void flushSyncQueue();
              }
              setShowSyncToast((prev) => !prev);
              setTimeout(() => setShowSyncToast(false), 2600);
            }}
            aria-label="동기화 상태"
            title={getSyncStatusLabel()}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]"
          >
            {renderSyncIcon()}
          </button>

          <button
            type="button"
            onClick={() => {
              setIsQuickMenuOpen(false);
              setSettingsOpen(true);
            }}
            aria-label="환경설정 열기"
            title="통합 환경설정"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]"
          >
            <Settings className="h-[18px] w-[18px]" />
          </button>
        </div>
      </header>

      {/* Quick Writing Focus Toggle Popover (direction/4.md Section 3) */}
      {isQuickMenuOpen && !isDistractionFree && (
        <div
          style={{
            backgroundColor:
              'color-mix(in srgb, var(--surface-sheets) 86%, transparent)',
          }}
          className="absolute right-3 top-14 z-30 w-72 rounded-2xl border border-[var(--divider)] p-3.5 shadow-2xl backdrop-blur-xl sm:right-5"
        >
          <div className="mb-2.5 flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              집필 집중 · 구두점 빠른 토글
            </span>
            <button
              type="button"
              onClick={() => {
                setIsQuickMenuOpen(false);
                setSettingsOpen(true);
              }}
              className="text-[11px] font-medium text-[var(--accent)] hover:underline"
            >
              전체 설정
            </button>
          </div>

          <div className="space-y-1.5">
            {/* Typewriter Mode Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={typewriterMode}
              onClick={toggleTypewriterMode}
              className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
            >
              <span className="flex items-center gap-2.5">
                <AlignVerticalJustifyCenter className="h-4 w-4 text-[var(--accent)]" />
                <span>
                  <span className="block text-xs font-medium text-[var(--text-primary)]">
                    타자기 모드
                  </span>
                  <span className="block text-[10px] text-[var(--text-muted)]">
                    커서 줄을 화면 수직 중앙에 고정
                  </span>
                </span>
              </span>
              <span
                className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                  typewriterMode
                    ? 'bg-[var(--accent)]'
                    : 'bg-black/15 dark:bg-white/20'
                }`}
              >
                <span
                  className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    typewriterMode ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>

            {/* Paragraph Focus Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={paragraphFocus}
              onClick={toggleParagraphFocus}
              className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
            >
              <span className="flex items-center gap-2.5">
                <Eye className="h-4 w-4 text-[var(--accent)]" />
                <span>
                  <span className="block text-xs font-medium text-[var(--text-primary)]">
                    문단 포커스
                  </span>
                  <span className="block text-[10px] text-[var(--text-muted)]">
                    현재 작성 중인 문단만 선명하게 강조
                  </span>
                </span>
              </span>
              <span
                className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                  paragraphFocus
                    ? 'bg-[var(--accent)]'
                    : 'bg-black/15 dark:bg-white/20'
                }`}
              >
                <span
                  className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    paragraphFocus ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>

            {/* Smart Punctuation Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={smartPunctuation}
              onClick={toggleSmartPunctuation}
              className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
            >
              <span className="flex items-center gap-2.5">
                <Quote className="h-4 w-4 text-[var(--accent)]" />
                <span>
                  <span className="block text-xs font-medium text-[var(--text-primary)]">
                    스마트 구두점
                  </span>
                  <span className="block text-[10px] text-[var(--text-muted)]">
                    … · ― · “” · ‘’ 자동 변환
                  </span>
                </span>
              </span>
              <span
                className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                  smartPunctuation
                    ? 'bg-[var(--accent)]'
                    : 'bg-black/15 dark:bg-white/20'
                }`}
              >
                <span
                  className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    smartPunctuation ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>
          </div>

          <div className="my-2.5 h-px bg-[var(--divider)]" />

          {/* Counter Mode Quick Selector */}
          <div className="px-1">
            <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              카운터 표시 방식
            </span>
            <div className="space-y-1">
              {COUNTER_MODE_OPTIONS.map((opt) => {
                const selected = settings.counterMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateSettings({ counterMode: opt.id })}
                    className={`flex min-h-[36px] w-full items-center justify-between rounded-lg px-2.5 text-xs transition-colors ${
                      selected
                        ? 'bg-[var(--selection-bg)] font-semibold text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {selected && <Check className="h-3.5 w-3.5" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Subtle Sync Status Popover */}
      {showSyncToast && !isDistractionFree && (
        <div className="pointer-events-none absolute right-4 top-14 z-30 rounded-xl bg-[var(--surface-library)] px-3 py-2 text-xs text-[var(--text-secondary)] shadow-lg">
          {getSyncStatusLabel()}
        </div>
      )}

      {/* Step 4 Section 4: Backdrop-blur Quick Reference Floating Card */}
      {isInspectorOpen && activeSheet && activeDoc && (
        <QuickReferenceCard
          sheet={activeSheet}
          doc={activeDoc}
          smartPunctuation={smartPunctuation}
          onUpdateSynopsis={(synopsis) =>
            updateSheetSynopsis(activeSheet.uuid, synopsis)
          }
          onUpdateNotes={(notes) => updateSheetNotes(activeSheet.uuid, notes)}
          onClose={() => setInspectorOpen(false)}
        />
      )}

      {/* Center Plain Text Block Writing Canvas */}
      {activeSheet && activeDoc ? (
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          onClick={(e) => {
            if (isQuickMenuOpen) {
              setIsQuickMenuOpen(false);
            }
            if (isDistractionFree) {
              setDistractionFree(false);
            }
            if (e.target === e.currentTarget) {
              proseEditorRef.current?.focus();
            }
          }}
          style={{
            paddingLeft: 'min(var(--editor-padding-x), 22%)',
            paddingRight: 'min(var(--editor-padding-x), 22%)',
            paddingTop: typewriterMode
              ? 'calc(var(--app-height, 100vh) * 0.5)'
              : '1rem',
            paddingBottom: typewriterMode
              ? 'calc(var(--app-height, 100vh) * 0.5)'
              : '7rem',
          }}
          className="flex-1 overflow-y-auto"
        >
          <div
            style={{ fontFamily: 'var(--editor-font-family)' }}
            className="mx-auto w-full max-w-[720px]"
          >
            {/* Sheet Title */}
            <input
              type="text"
              value={activeSheet.title}
              onBeforeInput={handleTitleBeforeInput}
              onChange={(e) => {
                setDistractionFree(true);
                renameBinderItem(activeSheet.uuid, e.target.value, true);
              }}
              onFocus={() => setIsProseFocused(false)}
              onBlur={(e) => {
                const trimmed = e.target.value.trim();
                renameBinderItem(
                  activeSheet.uuid,
                  trimmed || '제목 없는 시트',
                  true
                );
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  proseEditorRef.current?.focus();
                }
              }}
              placeholder="제목 없음"
              style={{
                color: 'var(--editor-text)',
                caretColor: 'var(--editor-accent)',
              }}
              className={`select-text mb-6 w-full bg-transparent text-2xl font-semibold tracking-tight transition-opacity duration-200 placeholder:text-[var(--text-muted)]/50 focus:outline-none sm:text-[26px] ${
                paragraphFocus && isProseFocused ? 'opacity-30' : 'opacity-100'
              }`}
            />

            {/* Block-level Plain Text Prose Editor (Step 3 + Step 4 extensions) */}
            <PlainTextProseEditor
              key={activeSheet.uuid}
              ref={proseEditorRef}
              value={activeDoc.content}
              smartPunctuation={smartPunctuation}
              paragraphFocus={paragraphFocus}
              onUserTyping={() => {
                if (isQuickMenuOpen) setIsQuickMenuOpen(false);
                setDistractionFree(true);
              }}
              onCaretActivity={(view) => {
                if (typewriterMode) {
                  scheduleTypewriterScroll(view, 'smooth');
                }
              }}
              onFocusChange={(focused) => setIsProseFocused(focused)}
              onChange={(nextText) =>
                updateSheetContent(activeSheet.uuid, nextText)
              }
              layoutMeasureKey={layoutMeasureKey}
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <p className="text-base font-medium text-[var(--text-secondary)]">
            {hasOpenProject
              ? '선택된 텍스트 시트가 없습니다'
              : '열린 Scrivener 프로젝트가 없습니다'}
          </p>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[var(--text-muted)]">
            {hasOpenProject
              ? '문서 목록에서 시트를 선택하거나 새 텍스트 시트를 만들어 집필을 시작하세요.'
              : 'Google Drive 또는 기기 내부의 .scriv 프로젝트를 열어 원고를 불러오거나 새 시트를 생성하세요.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {!hasOpenProject && (
              <button
                type="button"
                onClick={() => setProjectExplorerOpen(true)}
                className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-medium text-white transition-opacity hover:opacity-90"
              >
                <FolderSearch className="h-4 w-4" />
                <span>Scrivener 프로젝트 열기</span>
              </button>
            )}
            {!isInsideTrash(binder, selectedFolderId) && (
              <button
                type="button"
                onClick={() => addTextSheet(selectedFolderId, '제목 없는 시트')}
                className={`flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-medium transition-opacity hover:opacity-90 ${
                  hasOpenProject
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--selection-bg)] text-[var(--accent)]'
                }`}
              >
                <FilePlus2 className="h-4 w-4" />
                <span>새 텍스트 시트 만들기</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bottom-Right Minimal Translucent Real-Time Counter Badge (direction/4.md Section 2) */}
      {activeSheet && activeDoc && (
        <div className="pointer-events-none absolute bottom-2 right-3 z-20 sm:bottom-3 sm:right-5">
          <button
            type="button"
            onClick={cycleCounterMode}
            title="클릭하여 글자수(공백 포함) / 글자수(공백 미포함) / 단어수 전환"
            className={`pointer-events-auto flex min-h-[44px] min-w-[44px] items-center justify-end px-2 transition-opacity duration-300 ${
              isDistractionFree
                ? 'opacity-45 hover:opacity-90'
                : 'opacity-85 hover:opacity-100'
            }`}
          >
            <span className="rounded-full border border-[var(--divider)] bg-[var(--surface-sheets)]/80 px-3 py-1 text-[11px] font-medium tabular-nums text-[var(--text-muted)] shadow-sm backdrop-blur-md">
              {formatCounter(activeDoc.content, settings.counterMode)}
            </span>
          </button>
        </div>
      )}
    </main>
  );
};
