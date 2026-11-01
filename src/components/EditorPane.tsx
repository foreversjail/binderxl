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
import { computeSmartPunctuationEdit } from '../lib/editor/smartPunctuation';
import { useI18n } from '../lib/i18n';
import { useScrivStore } from '../store/useScrivStore';
import { useThemeStudioStore } from '../store/useThemeStudioStore';
import { CounterMode } from '../types/scrivener';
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

export const EditorPane: React.FC = () => {
  const { locale, t } = useI18n();
  const binder = useScrivStore((s) => s.binder);
  const documents = useScrivStore((s) => s.documents);
  const selectedFolderId = useScrivStore((s) => s.selectedFolderId);
  const selectedSheetId = useScrivStore((s) => s.selectedSheetId);
  const storageKind = useScrivStore((s) => s.storageKind);
  const localProjectRoot = useScrivStore((s) => s.localProjectRoot);
  const driveMapping = useScrivStore((s) => s.driveMapping);
  const dropboxMapping = useScrivStore((s) => s.dropboxMapping);
  const driveStatus = useScrivStore((s) => s.driveStatus);
  const dropboxStatus = useScrivStore((s) => s.dropboxStatus);
  const settings = useScrivStore((s) => s.settings);
  const syncNow = useScrivStore((s) => s.syncNow);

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
    driveMapping ||
      dropboxMapping ||
      (storageKind === 'local' && localProjectRoot)
  );

  const counterModeOptions: { id: CounterMode; label: string }[] = [
    { id: 'chars', label: t.editor.counterOptions.chars },
    { id: 'charsNoSpace', label: t.editor.counterOptions.charsNoSpace },
    { id: 'words', label: t.editor.counterOptions.words },
  ];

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

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void syncNow();
        setShowSyncToast(true);
        setTimeout(() => setShowSyncToast(false), 2600);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [syncNow]);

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
      if (driveStatus.syncState === 'syncing') {
        return (
          <RefreshCw className="h-[17px] w-[17px] animate-spin text-[var(--accent)]" />
        );
      }
      if (driveStatus.syncState === 'pending' || driveStatus.dirtyCount > 0) {
        return (
          <span className="relative inline-flex items-center justify-center">
            <Smartphone className="h-[18px] w-[18px] text-[var(--text-secondary)]" />
            <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-amber-500" />
          </span>
        );
      }
      return (
        <span className="relative inline-flex items-center justify-center">
          <Smartphone className="h-[18px] w-[18px] text-[var(--text-secondary)]" />
          <Check className="absolute -bottom-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-[var(--editor-bg)] text-emerald-500" />
        </span>
      );
    }

    const activeCloudStatus =
      storageKind === 'dropbox' ? dropboxStatus : driveStatus;

    if (activeCloudStatus.syncState === 'conflict') {
      return <AlertTriangle className="h-[18px] w-[18px] text-amber-500" />;
    }

    if (!activeCloudStatus.connected || !activeCloudStatus.isOnline) {
      return (
        <span className="relative inline-flex items-center justify-center">
          <CloudOff className="h-[18px] w-[18px] text-[var(--text-muted)]" />
          {activeCloudStatus.dirtyCount > 0 && (
            <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-amber-500" />
          )}
        </span>
      );
    }

    if (activeCloudStatus.syncState === 'syncing') {
      return (
        <RefreshCw className="h-[17px] w-[17px] animate-spin text-[var(--accent)]" />
      );
    }

    if (
      activeCloudStatus.syncState === 'pending' ||
      activeCloudStatus.dirtyCount > 0
    ) {
      return (
        <span className="relative inline-flex items-center justify-center">
          <Cloud className="h-[18px] w-[18px] text-[var(--text-secondary)]" />
          <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-amber-500" />
        </span>
      );
    }

    if (activeCloudStatus.syncState === 'error') {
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
    const s = t.editor.syncStatus;
    if (storageKind === 'local') {
      if (driveStatus.syncState === 'syncing') {
        return s.localSaving;
      }
      if (driveStatus.syncState === 'pending' || driveStatus.dirtyCount > 0) {
        return settings.autoSaveEnabled
          ? s.localPendingAuto(
              driveStatus.dirtyCount,
              settings.autoSaveIntervalSec
            )
          : s.localPendingManual(driveStatus.dirtyCount);
      }
      return settings.autoSaveEnabled
        ? s.localSavedAuto(settings.autoSaveIntervalSec)
        : s.localSavedManual;
    }
    const isDropbox = storageKind === 'dropbox';
    const activeCloudStatus = isDropbox ? dropboxStatus : driveStatus;
    const hasCloudMapping = isDropbox
      ? Boolean(dropboxMapping)
      : Boolean(driveMapping);

    if (activeCloudStatus.syncState === 'conflict') {
      return s.conflictDetected;
    }
    if (!activeCloudStatus.connected && !hasCloudMapping) {
      return s.noCloudProject;
    }
    if (!activeCloudStatus.connected || !activeCloudStatus.isOnline) {
      return activeCloudStatus.dirtyCount > 0
        ? s.offlineDirty(activeCloudStatus.dirtyCount)
        : s.offlineClean;
    }
    if (activeCloudStatus.syncState === 'syncing') {
      return isDropbox ? s.syncingDropbox : s.syncingDrive;
    }
    if (
      activeCloudStatus.syncState === 'pending' ||
      activeCloudStatus.dirtyCount > 0
    ) {
      return settings.autoSaveEnabled
        ? s.drivePendingAuto(
            activeCloudStatus.dirtyCount,
            settings.autoSaveIntervalSec
          )
        : s.drivePendingManual(activeCloudStatus.dirtyCount);
    }
    if (activeCloudStatus.syncState === 'error') {
      return activeCloudStatus.errorMessage || s.syncErrorRetry;
    }
    return settings.autoSaveEnabled
      ? s.driveSyncedAuto(settings.autoSaveIntervalSec)
      : s.driveSyncedManual;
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
        className={`z-20 flex min-h-[56px] shrink-0 items-center justify-between px-3 pt-1 transition-all duration-500 ease-out sm:h-14 sm:px-5 sm:pt-0 ${
          isDistractionFree
            ? 'pointer-events-none -translate-y-2 opacity-0'
            : 'translate-y-0 opacity-100'
        }`}
      >
        {/* Left: Sidebar Toggle Button (44x44px minimum touch target) */}
        <button
          type="button"
          onClick={handleSidebarButtonClick}
          aria-label={t.editor.sidebarToggleAria}
          title={t.editor.sidebarToggleTitle}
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
            aria-label={t.editor.quickFocusAria}
            title={t.editor.quickFocusTitle}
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
            aria-label={t.editor.synopsisNotesAria}
            title={t.editor.synopsisNotesTitle}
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
              if (storageKind === 'local' && driveStatus.dirtyCount > 0) {
                void syncNow();
              } else {
                const cloudStatus =
                  storageKind === 'dropbox' ? dropboxStatus : driveStatus;
                if (
                  cloudStatus.connected &&
                  cloudStatus.isOnline &&
                  cloudStatus.dirtyCount > 0
                ) {
                  void syncNow();
                }
              }
              setShowSyncToast((prev) => !prev);
              setTimeout(() => setShowSyncToast(false), 2600);
            }}
            aria-label={t.editor.syncStatusAria}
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
            aria-label={t.editor.openSettingsAria}
            title={t.editor.openSettingsTitle}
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
              {t.editor.quickPopoverTitle}
            </span>
            <button
              type="button"
              onClick={() => {
                setIsQuickMenuOpen(false);
                setSettingsOpen(true);
              }}
              className="text-[11px] font-medium text-[var(--accent)] hover:underline"
            >
              {t.editor.allSettingsButton}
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
                    {t.editor.typewriterTitle}
                  </span>
                  <span className="block text-[10px] text-[var(--text-muted)]">
                    {t.editor.typewriterDesc}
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
                    {t.editor.paragraphFocusTitle}
                  </span>
                  <span className="block text-[10px] text-[var(--text-muted)]">
                    {t.editor.paragraphFocusDesc}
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
                    {t.editor.smartPunctTitle}
                  </span>
                  <span className="block text-[10px] text-[var(--text-muted)]">
                    {t.editor.smartPunctDesc}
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
              {t.editor.counterDisplayHeading}
            </span>
            <div className="space-y-1">
              {counterModeOptions.map((opt) => {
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
                  trimmed || t.common.untitledSheet,
                  true
                );
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  proseEditorRef.current?.focus();
                }
              }}
              placeholder={t.common.untitled}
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
              placeholder={t.editor.prosePlaceholder}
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
              ? t.editor.noSheetSelectedTitle
              : t.editor.noProjectOpenTitle}
          </p>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[var(--text-muted)]">
            {hasOpenProject
              ? t.editor.noSheetSelectedDesc
              : t.editor.noProjectOpenDesc}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {!hasOpenProject && (
              <button
                type="button"
                onClick={() => setProjectExplorerOpen(true)}
                className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-medium text-white transition-opacity hover:opacity-90"
              >
                <FolderSearch className="h-4 w-4" />
                <span>{t.editor.openScrivProjectButton}</span>
              </button>
            )}
            {!isInsideTrash(binder, selectedFolderId) && (
              <button
                type="button"
                onClick={() =>
                  addTextSheet(selectedFolderId, t.common.untitledSheet)
                }
                className={`flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-medium transition-opacity hover:opacity-90 ${
                  hasOpenProject
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--selection-bg)] text-[var(--accent)]'
                }`}
              >
                <FilePlus2 className="h-4 w-4" />
                <span>{t.editor.createNewTextSheetButton}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bottom-Right Minimal Translucent Real-Time Counter Badge (direction/4.md Section 2) */}
      {activeSheet && activeDoc && (
        <div className="pointer-events-none absolute bottom-3 right-3 z-20 sm:bottom-3 sm:right-5">
          <button
            type="button"
            onClick={cycleCounterMode}
            title={t.editor.counterBadgeTitle}
            className={`pointer-events-auto flex min-h-[44px] min-w-[44px] items-center justify-end px-2 transition-opacity duration-300 ${
              isDistractionFree
                ? 'opacity-45 hover:opacity-90'
                : 'opacity-85 hover:opacity-100'
            }`}
          >
            <span className="rounded-full border border-[var(--divider)] bg-[var(--surface-sheets)]/80 px-3 py-1 text-[11px] font-medium tabular-nums text-[var(--text-muted)] shadow-sm backdrop-blur-md">
              {formatCounter(activeDoc.content, settings.counterMode, locale)}
            </span>
          </button>
        </div>
      )}
    </main>
  );
};
