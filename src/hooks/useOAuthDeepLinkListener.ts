import { useEffect } from 'react';
import { useScrivStore } from '../store/useScrivStore';

/**
 * Step 7 Section 3.2: Custom Deep-Link (`scrivulysses://oauth/callback`) & Loopback OAuth Listener
 * Receives Authorization Codes returning from the system default browser / Chrome Custom Tabs
 * and exchanges them for Access + Refresh Tokens via PKCE (`handleOAuthCallbackUrl`).
 */
export function useOAuthDeepLinkListener(): void {
  const handleOAuthCallbackUrl = useScrivStore((s) => s.handleOAuthCallbackUrl);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let unlistenFn: (() => void) | null = null;
    let cancelled = false;

    const processIncomingUrls = (urls: string[] | null | undefined) => {
      if (!urls || cancelled) return;
      for (const rawUrl of urls) {
        if (
          rawUrl &&
          (rawUrl.startsWith('scrivulysses://') || rawUrl.includes('code='))
        ) {
          void handleOAuthCallbackUrl(rawUrl).catch(() => {
            // Error state is already stored in driveStatus.errorMessage
          });
          break;
        }
      }
    };

    const isTauri =
      '__TAURI_INTERNALS__' in window || '__TAURI__' in window;

    if (isTauri) {
      void import('@tauri-apps/plugin-deep-link')
        .then(async ({ getCurrent, onOpenUrl }) => {
          if (cancelled) return;
          const initialUrls = await getCurrent().catch(() => null);
          processIncomingUrls(initialUrls);

          const unlisten = await onOpenUrl((urls) => {
            processIncomingUrls(urls);
          });
          if (cancelled) {
            unlisten();
          } else {
            unlistenFn = unlisten;
          }
        })
        .catch(() => {
          // Deep-link plugin unavailable in non-native environment
        });
    } else if (window.location.search.includes('code=')) {
      const fullHref = window.location.href;
      const cleanUrl = `${window.location.origin}${window.location.pathname}`;
      window.history.replaceState(window.history.state, '', cleanUrl);
      void handleOAuthCallbackUrl(fullHref).catch(() => {
        // Error state is stored in driveStatus.errorMessage
      });
    }

    return () => {
      cancelled = true;
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, [handleOAuthCallbackUrl]);
}
