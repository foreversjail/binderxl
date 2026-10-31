import { useEffect, useRef } from 'react';
import { MobilePane } from '../types/scrivener';
import { useScrivStore } from '../store/useScrivStore';

export interface ScrivHistoryState {
  scrivBackGuard: true;
  pane: MobilePane;
  depth: number;
  overlay?: boolean;
}

/**
 * Step 6 Section 2: Maps Mobile 3-Pane order `[에디터(3단) -> 문서 목록(2단) -> 바인더(1단)]`
 */
export function getPreviousMobilePane(current: MobilePane): MobilePane | null {
  if (current === 'editor') return 'sheets';
  if (current === 'sheets') return 'library';
  return null;
}

export function paneToHistoryDepth(pane: MobilePane): number {
  if (pane === 'editor') return 2;
  if (pane === 'sheets') return 1;
  return 0;
}

export function depthToMobilePane(depth: number): MobilePane {
  if (depth >= 2) return 'editor';
  if (depth === 1) return 'sheets';
  return 'library';
}

/**
 * Executes a single Android / System 'Back' step against `useScrivStore`.
 * Returns `true` if intercepted and handled within the app (`editor -> sheets -> library` or closing a modal),
 * or `false` if already at root (`library`, 1단) with no open overlays so the OS may exit normally.
 */
export function handleSystemBackStep(): boolean {
  const state = useScrivStore.getState();

  // Do not dismiss an active Sync Guard conflict modal without explicit user decision
  if (state.activeConflict) {
    return true;
  }

  if (state.isSettingsOpen) {
    state.setSettingsOpen(false);
    return true;
  }

  if (state.isProjectExplorerOpen) {
    state.setProjectExplorerOpen(false);
    return true;
  }

  if (state.isInspectorOpen) {
    state.setInspectorOpen(false);
    return true;
  }

  const prevPane = getPreviousMobilePane(state.activeMobilePane);
  if (prevPane) {
    // Ensure any unsynced edits in Editor (3단) are flushed to local IndexedDB & queued before stepping back
    if (state.activeMobilePane === 'editor') {
      void state.flushToLocalIndexedDbNow();
      if (
        state.driveStatus.connected &&
        state.driveStatus.isOnline &&
        state.driveStatus.dirtyCount > 0
      ) {
        void state.flushSyncQueue();
      }
    }
    state.setMobilePane(prevPane);
    return true;
  }

  return false;
}

interface UseAndroidBackNavigationOptions {
  enabled: boolean;
}

/**
 * Step 6 Section 2: Android System 'Back' Button & Gesture History Router
 * Synchronizes WebView `window.history` entries with `[바인더(1단, depth 0) -> 문서 목록(2단, depth 1) -> 에디터(3단, depth 2)]`
 * so Android's hardware Back button or edge-swipe Back gesture triggers `popstate` and steps backward one pane at a time
 * instead of abruptly terminating the app.
 */
export function useAndroidBackNavigation({
  enabled,
}: UseAndroidBackNavigationOptions): void {
  const activeMobilePane = useScrivStore((s) => s.activeMobilePane);
  const isSettingsOpen = useScrivStore((s) => s.isSettingsOpen);
  const isProjectExplorerOpen = useScrivStore((s) => s.isProjectExplorerOpen);
  const isInspectorOpen = useScrivStore((s) => s.isInspectorOpen);
  const activeConflict = useScrivStore((s) => s.activeConflict);

  const hasOverlay =
    isSettingsOpen ||
    isProjectExplorerOpen ||
    isInspectorOpen ||
    Boolean(activeConflict);

  const syncedDepthRef = useRef<number>(0);
  const handlingPopStateRef = useRef<boolean>(false);
  const programmaticDeltaRef = useRef<number>(0);

  // Initialize base history entry when mobile navigation activates
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const baseState: ScrivHistoryState = {
      scrivBackGuard: true,
      pane: 'library',
      depth: 0,
    };
    window.history.replaceState(baseState, '');
    syncedDepthRef.current = 0;

    const initialTargetDepth =
      paneToHistoryDepth(useScrivStore.getState().activeMobilePane) +
      (hasOverlay ? 1 : 0);

    for (let d = 1; d <= initialTargetDepth; d += 1) {
      const isOverlayStep = hasOverlay && d === initialTargetDepth;
      const stepState: ScrivHistoryState = {
        scrivBackGuard: true,
        pane: depthToMobilePane(Math.min(d, 2)),
        depth: d,
        overlay: isOverlayStep || undefined,
      };
      window.history.pushState(stepState, '');
    }
    syncedDepthRef.current = initialTargetDepth;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // Keep browser history stack depth aligned with UI pane & overlay transitions
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const targetDepth =
      paneToHistoryDepth(activeMobilePane) + (hasOverlay ? 1 : 0);

    if (handlingPopStateRef.current) {
      handlingPopStateRef.current = false;
      syncedDepthRef.current = targetDepth;
      return;
    }

    const currentDepth = syncedDepthRef.current;
    if (targetDepth > currentDepth) {
      for (let d = currentDepth + 1; d <= targetDepth; d += 1) {
        const isOverlayStep = hasOverlay && d === targetDepth;
        const nextState: ScrivHistoryState = {
          scrivBackGuard: true,
          pane: depthToMobilePane(Math.min(d, 2)),
          depth: d,
          overlay: isOverlayStep || undefined,
        };
        window.history.pushState(nextState, '');
      }
      syncedDepthRef.current = targetDepth;
    } else if (targetDepth < currentDepth) {
      const delta = targetDepth - currentDepth; // negative integer
      programmaticDeltaRef.current += 1;
      syncedDepthRef.current = targetDepth;
      window.history.go(delta);
    }
  }, [enabled, activeMobilePane, hasOverlay]);

  // Intercept Android WebView `popstate` + hybrid `backbutton` events
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const onPopState = () => {
      if (programmaticDeltaRef.current > 0) {
        programmaticDeltaRef.current -= 1;
        return;
      }

      const currentState = useScrivStore.getState();
      if (currentState.activeConflict) {
        // Keep user on conflict guard modal by restoring the popped entry
        const depth = paneToHistoryDepth(currentState.activeMobilePane) + 1;
        window.history.pushState(
          {
            scrivBackGuard: true,
            pane: currentState.activeMobilePane,
            depth,
            overlay: true,
          } satisfies ScrivHistoryState,
          ''
        );
        syncedDepthRef.current = depth;
        return;
      }

      handlingPopStateRef.current = true;
      const handled = handleSystemBackStep();
      if (!handled) {
        handlingPopStateRef.current = false;
        syncedDepthRef.current = 0;
      }
    };

    const onHardwareBackButton = (e: Event) => {
      const handled = handleSystemBackStep();
      if (handled) {
        e.preventDefault();
      }
    };

    window.addEventListener('popstate', onPopState);
    document.addEventListener('backbutton', onHardwareBackButton);
    return () => {
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('backbutton', onHardwareBackButton);
    };
  }, [enabled]);
}
