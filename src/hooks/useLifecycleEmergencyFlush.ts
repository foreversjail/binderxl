import { useEffect } from 'react';
import { useScrivStore } from '../store/useScrivStore';

/**
 * Step 6 Section 2: Emergency Local IndexedDB Flush on App Close / Hide
 * Prevents any manuscript loss if the user closes the window/app (`beforeunload`, `pagehide`,
 * Android `visibilitychange -> hidden`, or Tauri v2 desktop `onCloseRequested`) while edits are
 * not yet uploaded to Google Drive.
 */
export function useLifecycleEmergencyFlush(): void {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const flushIfNeeded = () => {
      const state = useScrivStore.getState();
      if (!state.isHydrated) return;
      void state.flushToLocalIndexedDbNow();
    };

    const handleBeforeUnload = () => {
      flushIfNeeded();
    };

    const handlePageHide = () => {
      flushIfNeeded();
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        flushIfNeeded();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Tauri v2 Desktop Window Close Guard: await IndexedDB flush cleanly before closing window
    let unlistenTauriClose: (() => void) | null = null;
    const isTauriRuntime =
      typeof window !== 'undefined' &&
      ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);

    if (isTauriRuntime) {
      let cancelled = false;
      import('@tauri-apps/api/window')
        .then(async ({ getCurrentWindow }) => {
          if (cancelled) return;
          const appWindow = getCurrentWindow();
          let isClosing = false;
          const unlisten = await appWindow.onCloseRequested(async (event) => {
            if (isClosing) return;
            isClosing = true;
            event.preventDefault();
            try {
              await useScrivStore.getState().flushToLocalIndexedDbNow();
            } finally {
              await appWindow.destroy();
            }
          });
          if (cancelled) {
            unlisten();
          } else {
            unlistenTauriClose = unlisten;
          }
        })
        .catch(() => {
          // Ignore if Tauri window API is unavailable (e.g. mobile WebView or browser)
        });

      return () => {
        cancelled = true;
        if (unlistenTauriClose) unlistenTauriClose();
        window.removeEventListener('beforeunload', handleBeforeUnload);
        window.removeEventListener('pagehide', handlePageHide);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      };
    }

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);
}
