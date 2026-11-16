import { useEffect } from 'react';
import { useScrivStore } from '../store/useScrivStore';

/**
 * Custom Deep-Link (`com.xl1004.xlbinder:/oauth2redirect`, `com.googleusercontent.apps.*:/oauth2redirect`,
 * `scrivulysses://oauth/callback`) & Native Rust Loopback (`http://127.0.0.1:<port>`) OAuth Listener.
 * - On Android, Google OAuth 2.0 Public PKCE returns directly via `com.xl1004.xlbinder:/oauth2redirect?code=...&state=...`
 *   (or `com.googleusercontent.apps.<prefix>:/oauth2redirect`) with zero `client_secret`, captured by both
 *   `tauri-plugin-deep-link` AND `MainActivity`'s `consumePendingOAuthRedirect()` bridge.
 * - On Desktop, Rust's loopback listener delivers the callback via `oauth-loopback-callback` / `consume_oauth_loopback_result`.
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
        rawUrl.startsWith('com.xl1004.xlbinder:') ||
        rawUrl.startsWith('com.googleusercontent.apps.') ||
        rawUrl.startsWith('scrivulysses://') ||
        rawUrl.startsWith('http://127.0.0.1:') ||
        rawUrl.includes('code=') ||
        rawUrl.includes('error=')
      );
    };

    const checkAndroidBridgeRedirect = (): boolean => {
      if (cancelled) return false;
      try {
        const bridgeUrl =
          window.__SCRIV_ANDROID_UI__?.consumePendingOAuthRedirect?.();
        if (bridgeUrl && !cancelled) {
          processIncomingUrls([bridgeUrl]);
          return true;
        }
      } catch {
        // Ignore bridge errors in non-Android environments
      }
      return false;
    };

    const checkPendingLoopbackResult = async () => {
      if (cancelled) return;
      checkAndroidBridgeRedirect();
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

    const onAndroidNativeOAuthEvent = () => {
      checkAndroidBridgeRedirect();
    };

    window.addEventListener(
      'binderxl-android-oauth-callback',
      onAndroidNativeOAuthEvent
    );

    if (isTauri) {
      // 1) Listen to custom Deep-Link returns (`com.xl1004.xlbinder:/oauth2redirect?...`, `scrivulysses://oauth/callback?...`)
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

      // 3) Check pending result on mount/focus/resume (for Android background -> foreground return)
      void checkPendingLoopbackResult();
      window.addEventListener('focus', onVisibilityOrFocus);
      window.addEventListener('pageshow', onVisibilityOrFocus);
      document.addEventListener('visibilitychange', onVisibilityOrFocus);
    } else if (!checkAndroidBridgeRedirect()) {
      if (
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
    }

    return () => {
      cancelled = true;
      window.removeEventListener(
        'binderxl-android-oauth-callback',
        onAndroidNativeOAuthEvent
      );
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

  // 4) While waiting for browser OAuth approval on Android/Windows, poll Android bridge + Rust loopback slot cleanly
  useEffect(() => {
    if (typeof window === 'undefined' || !isOAuthPending) return;
    const hasAndroidBridge = '__SCRIV_ANDROID_UI__' in window;
    const isTauri =
      '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
    if (!isTauri && !hasAndroidBridge) return;

    let active = true;
    const timer = setInterval(async () => {
      if (!active) return;
      try {
        const bridgeUrl =
          window.__SCRIV_ANDROID_UI__?.consumePendingOAuthRedirect?.();
        if (bridgeUrl && active) {
          void handleOAuthCallbackUrl(bridgeUrl).catch(() => {
            // Error handled in store
          });
          return;
        }
      } catch {
        // Ignore bridge error
      }
      if (!isTauri) return;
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
    }, 1000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isOAuthPending, handleOAuthCallbackUrl]);
}
