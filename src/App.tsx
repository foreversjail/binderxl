import React, { useEffect, useState } from 'react';
import { useScrivStore } from './store/useScrivStore';
import { useThemeStudioStore } from './store/useThemeStudioStore';
import {
  applyThemeCssVariables,
  syncMobilePaneSystemBars,
} from './utils/themeCssVars';
import { useVisualViewport } from './hooks/useVisualViewport';
import { useSwipeNavigation } from './hooks/useSwipeNavigation';
import { useAndroidBackNavigation } from './hooks/useAndroidBackNavigation';
import { useLifecycleEmergencyFlush } from './hooks/useLifecycleEmergencyFlush';
import { useOAuthDeepLinkListener } from './hooks/useOAuthDeepLinkListener';
import { useI18n } from './lib/i18n';
import { LibraryPane } from './components/LibraryPane';
import { SheetListPane } from './components/SheetListPane';
import { EditorPane } from './components/EditorPane';
import { SettingsModal } from './components/SettingsModal';
import { DriveProjectExplorerModal } from './components/DriveProjectExplorerModal';
import { ConflictResolutionModal } from './components/ConflictResolutionModal';

function useIsMobileViewport(breakpoint = 768): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < breakpoint : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [breakpoint]);

  return isMobile;
}

export const App: React.FC = () => {
  const hydrateFromStorage = useScrivStore((s) => s.hydrateFromStorage);
  const setNetworkOnline = useScrivStore((s) => s.setNetworkOnline);
  const activeMobilePane = useScrivStore((s) => s.activeMobilePane);
  const setMobilePane = useScrivStore((s) => s.setMobilePane);
  const desktopLayout = useScrivStore((s) => s.desktopLayout);
  const setProjectSearchOpen = useScrivStore((s) => s.setProjectSearchOpen);
  const isSettingsOpen = useScrivStore((s) => s.isSettingsOpen);
  const isProjectExplorerOpen = useScrivStore((s) => s.isProjectExplorerOpen);
  const activeConflict = useScrivStore((s) => s.activeConflict);

  const activeConfig = useThemeStudioStore((s) => s.activeConfig);
  const customFonts = useThemeStudioStore((s) => s.customFonts);
  const hydrateCustomFonts = useThemeStudioStore((s) => s.hydrateCustomFonts);

  const viewport = useVisualViewport();
  const isMobile = useIsMobileViewport(768);
  const { locale } = useI18n();

  // Keep <html lang="..."> synchronized with the resolved UI locale ('ko' | 'en')
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  // Global shortcut: Ctrl/Cmd + Shift + F opens Project-wide Integrated Search
  useEffect(() => {
    const handleGlobalSearchShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setProjectSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handleGlobalSearchShortcut);
    return () => window.removeEventListener('keydown', handleGlobalSearchShortcut);
  }, [setProjectSearchOpen]);

  // Step 6 Section 2: Android Back Button / Gesture (`[에디터(3단) -> 문서 목록(2단) -> 바인더(1단)]`)
  useAndroidBackNavigation({ enabled: isMobile });

  // Step 6 Section 2: Emergency Local IndexedDB Flush on App Close / Background
  useLifecycleEmergencyFlush();

  // Step 7 Section 3.2: Listen for `scrivulysses://oauth/callback` PKCE Deep Link returns
  useOAuthDeepLinkListener();

  // Hydrate Scrivener offline cache + stored custom .ttf/.otf fonts on app boot
  useEffect(() => {
    void hydrateFromStorage();
    void hydrateCustomFonts();
  }, [hydrateFromStorage, hydrateCustomFonts]);

  // Listen to browser network connectivity changes for Offline-First automatic sync recovery
  useEffect(() => {
    const onOnline = () => setNetworkOnline(true);
    const onOffline = () => setNetworkOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [setNetworkOnline]);

  // Synchronize all Theme & Typography Studio CSS variables in real time
  useEffect(() => {
    applyThemeCssVariables(activeConfig, customFonts);
  }, [activeConfig, customFonts]);

  // Keep Android top status bar & bottom Galaxy navigation bar seamlessly matched to the active mobile pane surface
  useEffect(() => {
    syncMobilePaneSystemBars(activeConfig, activeMobilePane, isMobile);
  }, [activeConfig, activeMobilePane, isMobile]);

  const anyModalOpen =
    isSettingsOpen || isProjectExplorerOpen || Boolean(activeConflict);

  const activeMobileSurfaceVar =
    activeMobilePane === 'library'
      ? 'var(--surface-library)'
      : activeMobilePane === 'sheets'
        ? 'var(--surface-sheets)'
        : 'var(--surface-editor)';

  const { activeIndex, dragOffsetPx, isDragging, swipeHandlers } =
    useSwipeNavigation({
      activePane: activeMobilePane,
      onChangePane: setMobilePane,
      disabled: !isMobile || anyModalOpen,
    });

  const showDesktopBinder = desktopLayout === 'three-pane';
  const showDesktopSheets = desktopLayout !== 'editor-only';

  return (
    <div
      data-testid="app-safe-area-shell"
      style={{
        height: `${viewport.height}px`,
        paddingTop: 'var(--safe-area-top)',
        paddingBottom: 'var(--safe-area-bottom)',
        paddingLeft: 'var(--safe-area-left)',
        paddingRight: 'var(--safe-area-right)',
        backgroundColor: isMobile
          ? activeMobileSurfaceVar
          : 'var(--surface-editor)',
        transform:
          viewport.offsetTop > 0
            ? `translateY(${viewport.offsetTop}px)`
            : undefined,
      }}
      className="relative box-border w-full overflow-hidden transition-colors duration-200"
    >
      {isMobile ? (
        /* Mobile 3-Pane Smooth Sliding Drawer Track (Pane 1 -> Pane 2 -> Pane 3) */
        <div
          {...swipeHandlers}
          style={{
            width: '300%',
            transform: `translate3d(calc(${-activeIndex * (100 / 3)}% + ${dragOffsetPx}px), 0, 0)`,
            transition: isDragging
              ? 'none'
              : 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="flex h-full will-change-transform"
        >
          <div className="h-full w-1/3 shrink-0">
            <LibraryPane />
          </div>
          <div className="h-full w-1/3 shrink-0 border-l border-[var(--divider)] shadow-[-8px_0_24px_rgba(0,0,0,0.04)]">
            <SheetListPane />
          </div>
          <div className="h-full w-1/3 shrink-0 border-l border-[var(--divider)] shadow-[-8px_0_24px_rgba(0,0,0,0.04)]">
            <EditorPane />
          </div>
        </div>
      ) : (
        /* Desktop Ulysses + Scrivener 3-Pane Sliding Studio */
        <div className="flex h-full w-full overflow-hidden">
          <div
            className={`h-full shrink-0 overflow-hidden transition-all duration-300 ease-out ${
              showDesktopBinder
                ? 'w-[244px] opacity-100 lg:w-[258px]'
                : 'pointer-events-none w-0 opacity-0'
            }`}
          >
            <div className="h-full w-[244px] lg:w-[258px]">
              <LibraryPane />
            </div>
          </div>

          <div
            className={`h-full shrink-0 overflow-hidden border-r border-[var(--divider)] transition-all duration-300 ease-out ${
              showDesktopSheets
                ? 'w-[300px] opacity-100 lg:w-[324px]'
                : 'pointer-events-none w-0 border-r-0 opacity-0'
            }`}
          >
            <div className="h-full w-[300px] lg:w-[324px]">
              <SheetListPane />
            </div>
          </div>

          <div className="h-full min-w-0 flex-1">
            <EditorPane />
          </div>
        </div>
      )}

      <SettingsModal />
      <DriveProjectExplorerModal />
      <ConflictResolutionModal />
    </div>
  );
};

export default App;
