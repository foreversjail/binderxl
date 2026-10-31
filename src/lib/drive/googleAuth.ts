export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_DRIVE_ABOUT_ENDPOINT =
  'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)';

const AUTH_STORAGE_KEY = 'scrivapp-google-auth-v1';
const PKCE_VERIFIER_KEY = 'scrivapp-google-pkce-verifier';
const PKCE_STATE_KEY = 'scrivapp-google-pkce-state';
const PKCE_REDIRECT_URI_KEY = 'scrivapp-google-pkce-redirect-uri';
export const GOOGLE_CLIENT_ID_STORAGE_KEY = 'scrivapp-google-client-id-v1';
export const GOOGLE_CLIENT_SECRET_STORAGE_KEY =
  'scrivapp-google-client-secret-v1';

export const DEFAULT_BUILTIN_GOOGLE_CLIENT_ID =
  'scrivapp-production-pkce-client.apps.googleusercontent.com';
export const DEFAULT_GOOGLE_DEEPLINK_REDIRECT_URI =
  'scrivulysses://oauth/callback';

export interface BuiltInGoogleOAuthConfig {
  clientId: string;
  clientSecret?: string;
  nativeRedirectUri: string;
  webRedirectUri: string;
}

export interface GoogleAuthSession {
  mode: 'oauth' | 'demo';
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number; // epoch ms
  scope: string;
  email: string | null;
  clientId?: string;
  clientSecret?: string;
}

interface GoogleIdentityTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GoogleAccountsWindow {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          prompt?: string;
          callback: (resp: GoogleIdentityTokenResponse) => void;
          error_callback?: (err: { message?: string; type?: string }) => void;
        }) => { requestAccessToken: (override?: { prompt?: string }) => void };
      };
    };
  };
}

let inMemorySession: GoogleAuthSession | null = null;
let silentRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let lastConsumedAuthCode: string | null = null;
let inFlightAuthCodePromise: Promise<GoogleAuthSession | null> | null = null;
let inFlightAuthCode: string | null = null;

/**
 * Resolves the optimal `fetch` implementation:
 * - Uses `customFetch` if explicitly supplied (e.g. unit tests or demo simulator).
 * - Inside Tauri native runtime (Windows / Android), uses `@tauri-apps/plugin-http` (`reqwest` + `rustls`)
 *   so Google OAuth token exchange & Drive REST calls never hit WebView CORS restrictions.
 * - Falls back to standard `globalThis.fetch` in web browsers.
 */
export async function resolvePlatformFetch(
  customFetch?: typeof fetch
): Promise<typeof fetch> {
  if (customFetch) {
    return customFetch;
  }
  const isTauriRuntime =
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
  if (isTauriRuntime) {
    try {
      const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http');
      return tauriFetch as unknown as typeof fetch;
    } catch {
      return fetch;
    }
  }
  return fetch;
}

function readStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (value === null) {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, value);
      }
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Step 7 Section 3.1: Reads production Google OAuth 2.0 PKCE configuration.
 * Honors runtime credentials saved in `localStorage` (when APK was built without GitHub Secrets)
 * and falls back to `.env` (`VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_CLIENT_SECRET`, `VITE_GOOGLE_OAUTH_REDIRECT_URI`).
 */
export function getBuiltInGoogleOAuthConfig(): BuiltInGoogleOAuthConfig {
  const env =
    (import.meta as unknown as { env?: Record<string, string> }).env ?? {};

  const storedClientId = (readStorage(GOOGLE_CLIENT_ID_STORAGE_KEY) || '').trim();
  const envClientId = (
    env.VITE_GOOGLE_CLIENT_ID || DEFAULT_BUILTIN_GOOGLE_CLIENT_ID
  ).trim();
  const clientId =
    storedClientId && storedClientId !== DEFAULT_BUILTIN_GOOGLE_CLIENT_ID
      ? storedClientId
      : envClientId;

  const storedSecret = (
    readStorage(GOOGLE_CLIENT_SECRET_STORAGE_KEY) || ''
  ).trim();
  const envSecret = (env.VITE_GOOGLE_CLIENT_SECRET || '').trim();
  const rawSecret = storedSecret || envSecret;
  const clientSecret = rawSecret.length > 0 ? rawSecret : undefined;

  const nativeRedirectUri = (
    env.VITE_GOOGLE_OAUTH_REDIRECT_URI || DEFAULT_GOOGLE_DEEPLINK_REDIRECT_URI
  ).trim();
  const defaultWebOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/`
      : 'http://localhost:1420/';
  const webRedirectUri = (
    env.VITE_GOOGLE_WEB_REDIRECT_URI || defaultWebOrigin
  ).trim();

  return {
    clientId,
    clientSecret,
    nativeRedirectUri,
    webRedirectUri,
  };
}

export function isRealGoogleClientIdConfigured(clientId?: string): boolean {
  const target = (clientId ?? getBuiltInGoogleOAuthConfig().clientId).trim();
  return Boolean(target && target !== DEFAULT_BUILTIN_GOOGLE_CLIENT_ID);
}

export function hasRuntimeSavedGoogleClientId(): boolean {
  const stored = (readStorage(GOOGLE_CLIENT_ID_STORAGE_KEY) || '').trim();
  return Boolean(stored && stored !== DEFAULT_BUILTIN_GOOGLE_CLIENT_ID);
}

/**
 * Computes Google's official reversed Client ID URI scheme for Android/iOS OAuth clients
 * (e.g. `123456-abc.apps.googleusercontent.com` -> `com.googleusercontent.apps.123456-abc:/oauth2redirect`).
 */
export function getReversedGoogleClientRedirectUri(
  clientId: string
): string | null {
  const suffix = '.apps.googleusercontent.com';
  const trimmed = clientId.trim();
  if (
    trimmed.endsWith(suffix) &&
    trimmed !== DEFAULT_BUILTIN_GOOGLE_CLIENT_ID
  ) {
    const prefix = trimmed.slice(0, -suffix.length);
    if (prefix) {
      return `com.googleusercontent.apps.${prefix}:/oauth2redirect`;
    }
  }
  return null;
}

export function loadSavedGoogleClientId(): string {
  const stored = readStorage(GOOGLE_CLIENT_ID_STORAGE_KEY);
  if (stored && stored.trim()) {
    return stored.trim();
  }
  return getBuiltInGoogleOAuthConfig().clientId;
}

export function saveGoogleClientId(clientId: string): void {
  const trimmed = clientId.trim();
  writeStorage(GOOGLE_CLIENT_ID_STORAGE_KEY, trimmed ? trimmed : null);
}

export function loadSavedGoogleClientSecret(): string {
  const stored = readStorage(GOOGLE_CLIENT_SECRET_STORAGE_KEY);
  if (stored && stored.trim()) {
    return stored.trim();
  }
  return getBuiltInGoogleOAuthConfig().clientSecret ?? '';
}

export function saveGoogleClientSecret(clientSecret: string): void {
  const trimmed = clientSecret.trim();
  writeStorage(GOOGLE_CLIENT_SECRET_STORAGE_KEY, trimmed ? trimmed : null);
}

export function saveGoogleOAuthCredentials(params: {
  clientId: string;
  clientSecret?: string;
}): void {
  saveGoogleClientId(params.clientId);
  if (params.clientSecret !== undefined) {
    saveGoogleClientSecret(params.clientSecret);
  }
}

export function loadGoogleAuthSession(): GoogleAuthSession | null {
  if (inMemorySession) return inMemorySession;
  const raw = readStorage(AUTH_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as GoogleAuthSession;
    if (!parsed || typeof parsed.accessToken !== 'string') return null;
    inMemorySession = parsed;
    return parsed;
  } catch {
    return null;
  }
}

export function saveGoogleAuthSession(session: GoogleAuthSession | null): void {
  inMemorySession = session;
  writeStorage(AUTH_STORAGE_KEY, session ? JSON.stringify(session) : null);
  if (!session) {
    stopSilentTokenRefresh();
  }
}

export function clearGoogleAuthSession(): void {
  lastConsumedAuthCode = null;
  saveGoogleAuthSession(null);
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Generates an OAuth 2.0 PKCE code_verifier & S256 code_challenge (SHA-256).
 */
export async function createPkcePair(): Promise<{
  codeVerifier: string;
  codeChallenge: string;
}> {
  const randomBytes = new Uint8Array(32);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < randomBytes.length; i += 1) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const codeVerifier = base64UrlEncode(randomBytes);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(codeVerifier);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return {
      codeVerifier,
      codeChallenge: base64UrlEncode(new Uint8Array(digest)),
    };
  }

  return {
    codeVerifier,
    codeChallenge: codeVerifier,
  };
}

/**
 * Builds the Google OAuth 2.0 authorization URL requesting `https://www.googleapis.com/auth/drive`
 * and `access_type=offline` with PKCE `S256` so a refresh_token is issued.
 */
export async function buildGoogleOAuthAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state?: string;
}): Promise<{ url: string; codeVerifier: string }> {
  const { codeVerifier, codeChallenge } = await createPkcePair();
  writeStorage(PKCE_VERIFIER_KEY, codeVerifier);
  writeStorage(PKCE_REDIRECT_URI_KEY, params.redirectUri);
  if (params.state) {
    writeStorage(PKCE_STATE_KEY, params.state);
  }

  const query = new URLSearchParams({
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    response_type: 'code',
    scope: GOOGLE_DRIVE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  if (params.state) {
    query.set('state', params.state);
  }

  return {
    url: `${GOOGLE_AUTH_ENDPOINT}?${query.toString()}`,
    codeVerifier,
  };
}

/**
 * Opens the external system default browser (Android Chrome / Samsung Internet / Windows default browser)
 * using Tauri v2's `tauri-plugin-opener` (both Rust command & JS API) with desktop `plugin-shell` fallback.
 * Never opens Google OAuth inside an embedded Android WebView (blocked by Google `403 disallowed_useragent`).
 */
async function openSystemAuthBrowser(authUrl: string): Promise<void> {
  const errors: string[] = [];

  // 1) Primary: Native Rust `open_external_auth_url` command (`tauri_plugin_opener::OpenerExt`)
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_external_auth_url', { url: authUrl });
    return;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  // 2) Secondary: `@tauri-apps/plugin-opener` JS `openUrl` (Android & Desktop supported)
  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(authUrl);
    return;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  // 3) Tertiary: Chrome Custom Tabs (`inAppBrowser`) via `@tauri-apps/plugin-opener` on Android
  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(authUrl, 'inAppBrowser');
    return;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  // 4) Desktop legacy fallback: `@tauri-apps/plugin-shell`
  try {
    const { open } = await import('@tauri-apps/plugin-shell');
    await open(authUrl);
    return;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  throw new Error(
    `시스템 기본 브라우저(Chrome 등)에서 Google 로그인 창을 열지 못했습니다. (${
      errors[0] || '알 수 없는 오류'
    })`
  );
}

/**
 * Step 7 Section 3.2: Launches the one-click `[Google 계정으로 계속하기]` OAuth 2.0 + PKCE flow.
 * - On Tauri native runtime (Android / Windows), automatically spins up the local `127.0.0.1:<port>`
 *   loopback listener in Rust (and bounces Android Chrome back via `scrivulysses://oauth/callback`),
 *   so a single Google Cloud "Desktop app" OAuth Client ID works across Windows, Android phones, and tablets!
 * - Falls back to `scrivulysses://oauth/callback` deep-link or web redirect when appropriate.
 */
export async function launchOneClickGoogleOAuthPkce(options?: {
  openExternalUrl?: (url: string) => Promise<void>;
  isNativeRuntime?: boolean;
}): Promise<{
  authUrl: string;
  state: string;
  codeVerifier: string;
  redirectUri: string;
}> {
  const config = getBuiltInGoogleOAuthConfig();

  if (!options?.openExternalUrl && !isRealGoogleClientIdConfigured(config.clientId)) {
    throw new Error(
      'Google Cloud OAuth 인증 키가 아직 등록되지 않았습니다. 앱 내 [인증 키 직접 입력]에 클라이언트 ID와 보안 비밀번호를 입력하거나 GitHub Secrets에 등록해 주세요.'
    );
  }

  const hasTauriInternals =
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
  const isTauri = options?.isNativeRuntime ?? hasTauriInternals;

  let redirectUri = isTauri ? config.nativeRedirectUri : config.webRedirectUri;

  // In real Tauri runtime (Windows / Android), start the Rust 127.0.0.1:<port> loopback listener
  // so Google OAuth "Desktop app" Client IDs work seamlessly without SHA-1 or redirect URI mismatch errors.
  if (hasTauriInternals && !options?.openExternalUrl) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const loopbackUrl = await invoke<string>('start_oauth_loopback_listener');
      if (loopbackUrl && loopbackUrl.startsWith('http://127.0.0.1:')) {
        redirectUri = loopbackUrl;
      }
    } catch {
      // Fall back to configured deep-link / reversed client ID URI
      const reversed = getReversedGoogleClientRedirectUri(config.clientId);
      if (reversed && !config.clientSecret) {
        redirectUri = reversed;
      }
    }
  }

  const stateNonce = `scriv_${Math.random().toString(36).slice(2, 12)}`;

  const { url: authUrl, codeVerifier } = await buildGoogleOAuthAuthorizeUrl({
    clientId: config.clientId,
    redirectUri,
    state: stateNonce,
  });

  if (options?.openExternalUrl) {
    await options.openExternalUrl(authUrl);
  } else if (isTauri) {
    await openSystemAuthBrowser(authUrl);
  } else if (typeof window !== 'undefined') {
    window.location.assign(authUrl);
  }

  return {
    authUrl,
    state: stateNonce,
    codeVerifier,
    redirectUri,
  };
}

/**
 * Step 7 Section 3.2: Handles an incoming custom Deep Link (`scrivulysses://oauth/callback?code=...`)
 * or loopback callback URL (`http://127.0.0.1:<port>/?code=...`), exchanges the Authorization Code + PKCE
 * `code_verifier` for `access_token` + `refresh_token`, persists the session, and starts Silent Refresh.
 */
export async function completeGoogleOAuthCallbackUrl(
  callbackUrl: string,
  fetchImpl?: typeof fetch,
  onSilentRefresh?: (session: GoogleAuthSession) => void
): Promise<GoogleAuthSession | null> {
  let parsed: URL;
  try {
    parsed = new URL(callbackUrl);
  } catch {
    return null;
  }

  const errorParam = parsed.searchParams.get('error');
  if (errorParam) {
    throw new Error(`Google OAuth 승인이 거부되었습니다: ${errorParam}`);
  }

  const code = parsed.searchParams.get('code');
  if (!code) {
    return null;
  }

  // Deduplicate if both loopback event and Android deep-link bounce deliver the same auth code
  if (lastConsumedAuthCode === code) {
    return loadGoogleAuthSession();
  }
  if (inFlightAuthCode === code && inFlightAuthCodePromise) {
    return inFlightAuthCodePromise;
  }

  const expectedState = readStorage(PKCE_STATE_KEY);
  const returnedState = parsed.searchParams.get('state');
  if (expectedState && returnedState && expectedState !== returnedState) {
    throw new Error('OAuth 2.0 state 검증에 실패했습니다. 다시 시도해 주세요.');
  }

  const config = getBuiltInGoogleOAuthConfig();
  const redirectUri =
    readStorage(PKCE_REDIRECT_URI_KEY) ||
    (callbackUrl.startsWith('scrivulysses://')
      ? config.nativeRedirectUri
      : callbackUrl.startsWith('http://127.0.0.1:')
        ? `${parsed.protocol}//${parsed.host}`
        : config.webRedirectUri);

  inFlightAuthCode = code;
  inFlightAuthCodePromise = (async () => {
    try {
      const session = await exchangeAuthorizationCodeForTokens(
        {
          code,
          clientId: config.clientId,
          clientSecret: config.clientSecret,
          redirectUri,
        },
        fetchImpl
      );

      lastConsumedAuthCode = code;
      writeStorage(PKCE_STATE_KEY, null);
      writeStorage(PKCE_REDIRECT_URI_KEY, null);

      scheduleSilentTokenRefresh(onSilentRefresh, fetchImpl);
      return session;
    } finally {
      inFlightAuthCode = null;
      inFlightAuthCodePromise = null;
    }
  })();

  return inFlightAuthCodePromise;
}

/**
 * Exchanges an OAuth 2.0 authorization code for an access_token + refresh_token.
 */
export async function exchangeAuthorizationCodeForTokens(
  params: {
    code: string;
    clientId: string;
    redirectUri: string;
    codeVerifier?: string;
    clientSecret?: string;
  },
  fetchImpl?: typeof fetch
): Promise<GoogleAuthSession> {
  const effectiveFetch = await resolvePlatformFetch(fetchImpl);
  const verifier = params.codeVerifier ?? readStorage(PKCE_VERIFIER_KEY) ?? '';
  const effectiveSecret =
    params.clientSecret ?? getBuiltInGoogleOAuthConfig().clientSecret;

  const body = new URLSearchParams({
    code: params.code,
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    grant_type: 'authorization_code',
  });
  if (verifier) body.set('code_verifier', verifier);
  if (effectiveSecret) body.set('client_secret', effectiveSecret);

  const response = await effectiveFetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  if (!response.ok) {
    const errText = await response.text();
    if (errText.includes('client_secret is missing')) {
      throw new Error(
        '클라이언트 보안 비밀번호(Client Secret)가 누락되었습니다. 데스크톱 앱 유형의 OAuth 키는 보안 비밀번호(GOCSPX-...)를 함께 입력해 주세요.'
      );
    }
    throw new Error(`OAuth 2.0 토큰 교환 실패 (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };

  const expiresInMs = (data.expires_in ?? 3600) * 1000;
  const email = await fetchDriveAccountEmail(data.access_token, effectiveFetch);

  const session: GoogleAuthSession = {
    mode: 'oauth',
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt: Date.now() + expiresInMs,
    scope: data.scope ?? GOOGLE_DRIVE_SCOPE,
    email,
    clientId: params.clientId,
    clientSecret: effectiveSecret,
  };

  saveGoogleAuthSession(session);
  writeStorage(PKCE_VERIFIER_KEY, null);
  return session;
}

/**
 * Refreshes an expired or expiring access_token using the stored refresh_token.
 */
export async function refreshGoogleAccessToken(
  session: GoogleAuthSession,
  fetchImpl?: typeof fetch
): Promise<GoogleAuthSession> {
  const effectiveFetch = await resolvePlatformFetch(fetchImpl);
  const builtIn = getBuiltInGoogleOAuthConfig();
  const effectiveClientId = session.clientId || builtIn.clientId;
  const effectiveSecret = session.clientSecret ?? builtIn.clientSecret;

  if (!session.refreshToken || !effectiveClientId) {
    throw new Error(
      '리프레시 토큰이 없어 세션을 자동 갱신할 수 없습니다.'
    );
  }

  const body = new URLSearchParams({
    client_id: effectiveClientId,
    refresh_token: session.refreshToken,
    grant_type: 'refresh_token',
  });
  if (effectiveSecret) {
    body.set('client_secret', effectiveSecret);
  }

  const response = await effectiveFetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`액세스 토큰 갱신 실패 (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as {
    access_token: string;
    expires_in?: number;
    scope?: string;
    refresh_token?: string;
  };

  const updated: GoogleAuthSession = {
    ...session,
    clientId: effectiveClientId,
    clientSecret: effectiveSecret,
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? session.refreshToken,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    scope: data.scope ?? session.scope,
  };

  saveGoogleAuthSession(updated);
  return updated;
}

/**
 * Step 7 Section 3.2: Background Silent Refresh Scheduler
 * Proactively refreshes the OAuth 2.0 access token 90s before expiration using the stored refresh_token.
 */
export function stopSilentTokenRefresh(): void {
  if (silentRefreshTimer) {
    clearTimeout(silentRefreshTimer);
    silentRefreshTimer = null;
  }
}

export function scheduleSilentTokenRefresh(
  onRefreshed?: (session: GoogleAuthSession) => void,
  fetchImpl?: typeof fetch
): void {
  stopSilentTokenRefresh();
  const session = loadGoogleAuthSession();
  if (!session || session.mode !== 'oauth' || !session.refreshToken) {
    return;
  }

  const msUntilRefresh = Math.max(5_000, session.expiresAt - Date.now() - 90_000);
  silentRefreshTimer = setTimeout(() => {
    silentRefreshTimer = null;
    const current = loadGoogleAuthSession();
    if (!current || current.mode !== 'oauth' || !current.refreshToken) return;
    refreshGoogleAccessToken(current, fetchImpl)
      .then((refreshed) => {
        if (onRefreshed) onRefreshed(refreshed);
        scheduleSilentTokenRefresh(onRefreshed, fetchImpl);
      })
      .catch(() => {
        // Retry on next on-demand API call via ensureValidAccessToken
      });
  }, msUntilRefresh);
}

/**
 * Dynamically loads Google Identity Services (GIS) and requests an OAuth 2.0 access token
 * using the built-in Client ID if none is explicitly passed.
 */
export async function signInWithGoogleIdentityServices(
  clientId?: string,
  fetchImpl?: typeof fetch
): Promise<GoogleAuthSession> {
  const effectiveFetch = await resolvePlatformFetch(fetchImpl);
  const trimmedClientId = (
    clientId?.trim() || getBuiltInGoogleOAuthConfig().clientId
  ).trim();

  await ensureGoogleIdentityScriptLoaded();

  const gWin = window as unknown as GoogleAccountsWindow;
  const oauth2 = gWin.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services 라이브러리를 초기화하지 못했습니다.');
  }

  const tokenResp = await new Promise<GoogleIdentityTokenResponse>(
    (resolve, reject) => {
      const tokenClient = oauth2.initTokenClient({
        client_id: trimmedClientId,
        scope: GOOGLE_DRIVE_SCOPE,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(
              new Error(
                resp.error_description ||
                  resp.error ||
                  'Google 권한 승인이 취소되었습니다.'
              )
            );
            return;
          }
          resolve(resp);
        },
        error_callback: (err) => {
          reject(
            new Error(err.message || 'Google 로그인 팝업이 닫혔습니다.')
          );
        },
      });
      tokenClient.requestAccessToken({ prompt: 'consent' });
    }
  );

  const accessToken = tokenResp.access_token!;
  const email = await fetchDriveAccountEmail(accessToken, effectiveFetch);
  const session: GoogleAuthSession = {
    mode: 'oauth',
    accessToken,
    refreshToken: null,
    expiresAt: Date.now() + (tokenResp.expires_in ?? 3600) * 1000,
    scope: tokenResp.scope ?? GOOGLE_DRIVE_SCOPE,
    email,
    clientId: trimmedClientId,
  };

  saveGoogleAuthSession(session);
  return session;
}

function ensureGoogleIdentityScriptLoaded(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('브라우저 환경이 아닙니다.'));
  }
  const gWin = window as unknown as GoogleAccountsWindow;
  if (gWin.google?.accounts?.oauth2) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-gis-client="true"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Google Identity 스크립트 로드 실패')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.gisClient = 'true';
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error('네트워크 오류로 Google 로그인 스크립트를 불러오지 못했습니다.'));
    document.head.appendChild(script);
  });
}

/**
 * Fetches the authenticated user's email address from Google Drive API v3 `about` endpoint.
 */
export async function fetchDriveAccountEmail(
  accessToken: string,
  fetchImpl?: typeof fetch
): Promise<string | null> {
  try {
    const effectiveFetch = await resolvePlatformFetch(fetchImpl);
    const res = await effectiveFetch(GOOGLE_DRIVE_ABOUT_ENDPOINT, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      user?: { emailAddress?: string; displayName?: string };
    };
    return json.user?.emailAddress ?? null;
  } catch {
    return null;
  }
}

/**
 * Returns a valid access_token for Google Drive API v3 requests,
 * automatically refreshing via refresh_token (Silent Refresh) if expiring within 60s.
 */
export async function ensureValidAccessToken(
  fetchImpl?: typeof fetch
): Promise<string> {
  const session = loadGoogleAuthSession();
  if (!session) {
    throw new Error('Google Drive 로그인 세션이 없습니다.');
  }

  if (session.mode === 'demo') {
    return session.accessToken;
  }

  const isExpiring = session.expiresAt - Date.now() < 60_000;
  if (!isExpiring) {
    return session.accessToken;
  }

  if (session.refreshToken) {
    const refreshed = await refreshGoogleAccessToken(session, fetchImpl);
    return refreshed.accessToken;
  }

  throw new Error(
    'Google Drive 액세스 토큰이 만료되었습니다. 다시 로그인해 주세요.'
  );
}
