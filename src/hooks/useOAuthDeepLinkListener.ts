import { useEffect } from 'react';
import { useScrivStore } from '../store/useScrivStore';

/**
 * Custom Deep-Link (`scrivulysses://oauth/callback`, `com.googleusercontent.apps.*`)
 * & Native Rust Loopback (`http://127.0.0.1:<port>`) OAuth Listener.
 * - On Android loopback flow, Chrome returns via package-pinned `intent://oauth/callback?loopback=1#Intent;scheme=scrivulysses;package=com.xl1004.xlbinder;...`
 *   without placing the sensitive `code` into a custom URL scheme; the authorization code is consumed directly from Rust memory (`consume_oauth_loopback_result`).
 */
export function useOAuthDeepLinkListener(): void {
  const handleOAuthCallbackUrl = useScrivStore((s) => s.handleOAuthCallbackUrl);
  const isOAuthPending = useScrivStore((s) => s.isOAuthPending);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let unlistenDeepLink: (() => void) | null = null;
    let unlistenLoopbackEvent: (() => void) | null = null;
    let cancelled = false;

    const isTauri =
      '__TAURI_INTERNALS__' in window || '__TAURI__' in window;

    const isOAuthCallbackCandidate = (rawUrl: string): boolean => {
      return (
        rawUrl.startsWith('scrivulysses://') ||
        rawUrl.startsWith('com.googleusercontent.apps.') ||
        rawUrl.startsWith('http://127.0.0.1:') ||
        rawUrl.includes('code=') ||
        rawUrl.includes('error=')
      );
    };

    const checkPendingLoopbackResult = async () => {
      if (!isTauri || cancelled) return;
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const pendingUrl = await invoke<string | null>(
          'consume_oauth_loopback_result'
        );
        if (pendingUrl && !cancelled) {
          processIncomingUrls([pendingUrl]);
        }
      } catch {
        // Ignore if loopback state is unavailable
      }
    };

    const processIncomingUrls = (urls: string[] | null | undefined) => {
      if (!urls || cancelled) return;
      for (const rawUrl of urls) {
        if (!rawUrl || !isOAuthCallbackCandidate(rawUrl)) continue;
        // Package-pinned loopback wake-up signal (`scrivulysses://oauth/callback?loopback=1`):
        // fetch the sanitized authorization callback directly from Rust loopback state.
        if (
          rawUrl.startsWith('scrivulysses://') &&
          rawUrl.includes('loopback=1') &&
          !rawUrl.includes('code=') &&
          !rawUrl.includes('error=')
        ) {
          void checkPendingLoopbackResult();
          break;
        }
        void handleOAuthCallbackUrl(rawUrl).catch(() => {
          // Error state is stored in driveStatus.errorMessage / dropboxStatus.errorMessage
        });
        break;
      }
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkPendingLoopbackResult();
      }
    };

    if (isTauri) {
      // 1) Listen to custom Deep-Link returns (`scrivulysses://oauth/callback?...`)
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
            unlistenDeepLink = unlisten;
          }
        })
        .catch(() => {
          // Deep-link plugin unavailable in non-native environment
        });

      // 2) Listen to Rust loopback OAuth server events (`http://127.0.0.1:<port>/?code=...`)
      void import('@tauri-apps/api/event')
        .then(async ({ listen }) => {
          if (cancelled) return;
          const unlisten = await listen<string>(
            'oauth-loopback-callback',
            (event) => {
              if (event.payload) {
                processIncomingUrls([event.payload]);
              }
            }
          );
          if (cancelled) {
            unlisten();
          } else {
            unlistenLoopbackEvent = unlisten;
          }
        })
        .catch(() => {
          // Event API unavailable
        });

      // 3) Check pending result on focus/resume (for Android background -> foreground return)
      void checkPendingLoopbackResult();
      window.addEventListener('focus', onVisibilityOrFocus);
      window.addEventListener('pageshow', onVisibilityOrFocus);
      document.addEventListener('visibilitychange', onVisibilityOrFocus);
    } else if (
      window.location.search.includes('code=') ||
      window.location.search.includes('error=')
    ) {
      const fullHref = window.location.href;
      const cleanUrl = `${window.location.origin}${window.location.pathname}`;
      window.history.replaceState(window.history.state, '', cleanUrl);
      void handleOAuthCallbackUrl(fullHref).catch(() => {
        // Error state is stored in driveStatus.errorMessage / dropboxStatus.errorMessage
      });
    }

    return () => {
      cancelled = true;
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('pageshow', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      if (unlistenDeepLink) {
        unlistenDeepLink();
      }
      if (unlistenLoopbackEvent) {
        unlistenLoopbackEvent();
      }
    };
  }, [handleOAuthCallbackUrl]);

  // 4) While waiting for browser OAuth approval on Android/Windows, poll pending loopback slot cleanly
  // so returning from Chrome via Android Back/Recents immediately completes sign-in.
  useEffect(() => {
    if (typeof window === 'undefined' || !isOAuthPending) return;
    const isTauri =
      '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
    if (!isTauri) return;

    let active = true;
    const timer = setInterval(async () => {
      if (!active) return;
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const pendingUrl = await invoke<string | null>(
          'consume_oauth_loopback_result'
        );
        if (pendingUrl && active) {
          void handleOAuthCallbackUrl(pendingUrl).catch(() => {
            // Error handled in store
          });
        }
      } catch {
        // Ignore
      }
    }, 1200);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isOAuthPending, handleOAuthCallbackUrl]);
}
