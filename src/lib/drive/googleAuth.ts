import {
  constantTimeEqual,
  generateCsprngToken,
  readEphemeralOAuthValue,
  readVaultSecretSync,
  sanitizeUpstreamApiError,
  sanitizeUpstreamErrorReason,
  VAULT_KEYS,
  writeEphemeralOAuthValue,
  writeVaultSecretSync,
} from '../security/credentialVault';

export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
export const GOOGLE_DRIVE_FILE_SCOPE =
  'https://www.googleapis.com/auth/drive.file';
const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_DRIVE_ABOUT_ENDPOINT =
  'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)';

const PKCE_VERIFIER_KEY = 'binderxl-google-pkce-verifier';
const PKCE_STATE_KEY = 'binderxl-google-pkce-state';
const PKCE_REDIRECT_URI_KEY = 'binderxl-google-pkce-redirect-uri';
export const GOOGLE_CLIENT_ID_STORAGE_KEY = 'binderxl-google-client-id-v1';
export const GOOGLE_CLIENT_SECRET_STORAGE_KEY =
  VAULT_KEYS.GOOGLE_CLIENT_SECRET;
export const GOOGLE_DRIVE_SCOPE_MODE_STORAGE_KEY =
  'binderxl-google-drive-scope-mode-v1';

export const DEFAULT_BUILTIN_GOOGLE_CLIENT_ID =
  'binderxl-production-pkce-client.apps.googleusercontent.com';
export const DEFAULT_GOOGLE_DEEPLINK_REDIRECT_URI =
  'scrivulysses://oauth/callback';
export const ANDROID_PACKAGE_OAUTH_REDIRECT_URI =
  'com.xl1004.xlbinder:/oauth2redirect';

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

let silentRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let lastConsumedAuthCode: string | null = null;
let inFlightAuthCodePromise: Promise<GoogleAuthSession | null> | null = null;
let inFlightAuthCode: string | null = null;

/**
 * Detects whether the app is currently running inside the Android native WebView.
 */
export function isAndroidNativeRuntime(): boolean {
  if (typeof window !== 'undefined' && '__SCRIV_ANDROID_UI__' in window) {
    return true;
  }
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.userAgent === 'string' &&
    /\bAndroid\b/i.test(navigator.userAgent)
  ) {
    return true;
  }
  return false;
}

/**
 * Checks whether a redirect URI is a Google Android/iOS public custom URI scheme
 * (single-slash reverse-DNS scheme such as `com.xl1004.xlbinder:/oauth2redirect`
 * or `com.googleusercontent.apps.<prefix>:/oauth2redirect`), which MUST NOT send `client_secret`.
 */
export function isAndroidPublicCustomSchemeRedirectUri(
  redirectUri: string
): boolean {
  const trimmed = redirectUri.trim();
  return (
    trimmed.startsWith('com.xl1004.xlbinder:/') ||
    trimmed.startsWith('com.googleusercontent.apps.') ||
    /^[a-z0-9-]+(?:\.[a-z0-9-]+)+:\/(?!\/)/i.test(trimmed)
  );
}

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

function readPublicStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writePublicStorage(key: string, value: string | null): void {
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
 * Resolves the active Google Drive OAuth scope.
 * Defaults to `https://www.googleapis.com/auth/drive` (required to browse existing PC Scrivener `.scriv` folders),
 * while allowing least-privilege `drive.file` mode via runtime setting or `VITE_GOOGLE_DRIVE_SCOPE=drive.file`.
 */
export function resolveConfiguredGoogleDriveScope(
  envOverride?: Record<string, string>
): string {
  const savedMode = (
    readPublicStorage(GOOGLE_DRIVE_SCOPE_MODE_STORAGE_KEY) || ''
  ).trim();
  if (savedMode === 'drive.file' || savedMode === GOOGLE_DRIVE_FILE_SCOPE) {
    return GOOGLE_DRIVE_FILE_SCOPE;
  }
  if (savedMode === 'drive' || savedMode === GOOGLE_DRIVE_SCOPE) {
    return GOOGLE_DRIVE_SCOPE;
  }

  const env =
    envOverride ??
    ((import.meta as unknown as { env?: Record<string, string> }).env ?? {});
  const envScope = (env.VITE_GOOGLE_DRIVE_SCOPE || '').trim();
  if (envScope === 'drive.file' || envScope === GOOGLE_DRIVE_FILE_SCOPE) {
    return GOOGLE_DRIVE_FILE_SCOPE;
  }
  return GOOGLE_DRIVE_SCOPE;
}

export function setConfiguredGoogleDriveScopeMode(
  mode: 'drive' | 'drive.file' | null
): void {
  writePublicStorage(GOOGLE_DRIVE_SCOPE_MODE_STORAGE_KEY, mode);
}

/**
 * Reads Google OAuth 2.0 PKCE public client configuration.
 * - Security policy: NEVER reads `VITE_GOOGLE_CLIENT_SECRET` from frontend build env variables
 *   so client secrets can never be bundled into `dist/` or Android APK assets.
 * - On Android (`isAndroid === true`), uses `VITE_GOOGLE_ANDROID_CLIENT_ID` (falling back to `VITE_GOOGLE_CLIENT_ID`)
 *   with Google's official single-slash package custom URI scheme (`com.xl1004.xlbinder:/oauth2redirect`)
 *   and zero `clientSecret` (100% public PKCE client).
 */
export function getBuiltInGoogleOAuthConfig(
  envOverride?: Record<string, string>,
  options?: { isAndroid?: boolean }
): BuiltInGoogleOAuthConfig {
  const env =
    envOverride ??
    ((import.meta as unknown as { env?: Record<string, string> }).env ?? {});
  const isAndroid = options?.isAndroid ?? isAndroidNativeRuntime();

  const storedClientId = (
    readPublicStorage(GOOGLE_CLIENT_ID_STORAGE_KEY) || ''
  ).trim();
  const envAndroidClientId = (env.VITE_GOOGLE_ANDROID_CLIENT_ID || '').trim();
  const envDefaultClientId = (env.VITE_GOOGLE_CLIENT_ID || '').trim();
  const preferredEnvClientId = isAndroid
    ? envAndroidClientId || envDefaultClientId || DEFAULT_BUILTIN_GOOGLE_CLIENT_ID
    : envDefaultClientId || envAndroidClientId || DEFAULT_BUILTIN_GOOGLE_CLIENT_ID;

  const clientId =
    storedClientId && storedClientId !== DEFAULT_BUILTIN_GOOGLE_CLIENT_ID
      ? storedClientId
      : preferredEnvClientId;

  const storedSecret = (
    readVaultSecretSync(VAULT_KEYS.GOOGLE_CLIENT_SECRET) || ''
  ).trim();
  const clientSecret =
    !isAndroid && storedSecret.length > 0 ? storedSecret : undefined;

  let nativeRedirectUri: string;
  if (isAndroid) {
    const candidateAndroidRedirect = (
      env.VITE_GOOGLE_ANDROID_REDIRECT_URI ||
      env.VITE_GOOGLE_OAUTH_REDIRECT_URI ||
      ''
    ).trim();
    nativeRedirectUri = isAndroidPublicCustomSchemeRedirectUri(
      candidateAndroidRedirect
    )
      ? candidateAndroidRedirect
      : ANDROID_PACKAGE_OAUTH_REDIRECT_URI;
  } else {
    nativeRedirectUri = (
      env.VITE_GOOGLE_OAUTH_REDIRECT_URI || DEFAULT_GOOGLE_DEEPLINK_REDIRECT_URI
    ).trim();
  }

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
  const stored = (
    readPublicStorage(GOOGLE_CLIENT_ID_STORAGE_KEY) || ''
  ).trim();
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
  const stored = readPublicStorage(GOOGLE_CLIENT_ID_STORAGE_KEY);
  if (stored && stored.trim()) {
    return stored.trim();
  }
  return getBuiltInGoogleOAuthConfig().clientId;
}

export function saveGoogleClientId(clientId: string): void {
  const trimmed = clientId.trim();
  writePublicStorage(GOOGLE_CLIENT_ID_STORAGE_KEY, trimmed ? trimmed : null);
}

export function loadSavedGoogleClientSecret(): string {
  const stored = readVaultSecretSync(VAULT_KEYS.GOOGLE_CLIENT_SECRET);
  if (stored && stored.trim()) {
    return stored.trim();
  }
  return '';
}

export function saveGoogleClientSecret(clientSecret: string): void {
  const trimmed = clientSecret.trim();
  writeVaultSecretSync(
    VAULT_KEYS.GOOGLE_CLIENT_SECRET,
    trimmed ? trimmed : null
  );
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
  const raw = readVaultSecretSync(VAULT_KEYS.GOOGLE_AUTH_SESSION);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as GoogleAuthSession;
    if (!parsed || typeof parsed.accessToken !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveGoogleAuthSession(session: GoogleAuthSession | null): void {
  writeVaultSecretSync(
    VAULT_KEYS.GOOGLE_AUTH_SESSION,
    session ? JSON.stringify(session) : null
  );
  if (!session) {
    stopSilentTokenRefresh();
  }
}

export function clearGoogleAuthSession(): void {
  lastConsumedAuthCode = null;
  inFlightAuthCode = null;
  inFlightAuthCodePromise = null;
  writeEphemeralOAuthValue(PKCE_VERIFIER_KEY, null);
  writeEphemeralOAuthValue(PKCE_STATE_KEY, null);
  writeEphemeralOAuthValue(PKCE_REDIRECT_URI_KEY, null);
  saveGoogleAuthSession(null);
}

/**
 * Revokes an active Google OAuth 2.0 refresh/access token on Google's authorization server
 * (`POST https://oauth2.googleapis.com/revoke`). Swallows network errors so local logout always succeeds.
 */
export async function revokeGoogleAuthToken(
  tokenOrSession?: string | GoogleAuthSession | null,
  fetchImpl?: typeof fetch
): Promise<boolean> {
  const resolvedToken =
    typeof tokenOrSession === 'string'
      ? tokenOrSession.trim()
      : (() => {
          const target =
            tokenOrSession === undefined
              ? loadGoogleAuthSession()
              : tokenOrSession;
          if (!target || target.mode === 'demo') return '';
          return (target.refreshToken || target.accessToken || '').trim();
        })();

  if (!resolvedToken) {
    return false;
  }

  try {
    const effectiveFetch = await resolvePlatformFetch(fetchImpl);
    const body = new URLSearchParams({ token: resolvedToken });
    const response = await effectiveFetch(GOOGLE_REVOKE_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Generates an OAuth 2.0 PKCE code_verifier & S256 code_challenge (SHA-256) using CSPRNG only.
 */
export async function createPkcePair(): Promise<{
  codeVerifier: string;
  codeChallenge: string;
}> {
  if (
    typeof crypto === 'undefined' ||
    typeof crypto.getRandomValues !== 'function' ||
    !crypto.subtle
  ) {
    throw new Error(
      '보안 난수 생성기(Web Crypto CSPRNG / SHA-256)를 사용할 수 없는 환경입니다.'
    );
  }

  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const codeVerifier = base64UrlEncode(randomBytes);

  const encoded = new TextEncoder().encode(codeVerifier);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return {
    codeVerifier,
    codeChallenge: base64UrlEncode(new Uint8Array(digest)),
  };
}

/**
 * Builds the Google OAuth 2.0 authorization URL with PKCE `S256` and mandatory CSPRNG `state`.
 * Does NOT set `include_granted_scopes=true` to avoid incremental scope creep.
 */
export async function buildGoogleOAuthAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state?: string;
  scope?: string;
}): Promise<{ url: string; codeVerifier: string; state: string }> {
  const { codeVerifier, codeChallenge } = await createPkcePair();
  const effectiveState =
    params.state && params.state.trim().length > 0
      ? params.state.trim()
      : `scriv_goog_${generateCsprngToken(24)}`;
  const effectiveScope =
    params.scope && params.scope.trim().length > 0
      ? params.scope.trim()
      : resolveConfiguredGoogleDriveScope();

  writeEphemeralOAuthValue(PKCE_VERIFIER_KEY, codeVerifier);
  writeEphemeralOAuthValue(PKCE_REDIRECT_URI_KEY, params.redirectUri);
  writeEphemeralOAuthValue(PKCE_STATE_KEY, effectiveState);

  const query = new URLSearchParams({
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    response_type: 'code',
    scope: effectiveScope,
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state: effectiveState,
  });

  return {
    url: `${GOOGLE_AUTH_ENDPOINT}?${query.toString()}`,
    codeVerifier,
    state: effectiveState,
  };
}

function assertAllowedGoogleAuthorizeUrl(authUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(authUrl);
  } catch {
    throw new Error('유효하지 않은 Google 인증 URL입니다.');
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'accounts.google.com' ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    throw new Error('허용되지 않은 외부 인증 도메인입니다.');
  }
}

/**
 * Opens the external system default browser (Android Chrome / Samsung Internet / Windows default browser)
 * using Tauri v2's `tauri-plugin-opener` with strict HTTPS origin validation.
 */
async function openSystemAuthBrowser(authUrl: string): Promise<void> {
  assertAllowedGoogleAuthorizeUrl(authUrl);
  const errors: string[] = [];

  // 1) Primary: Native Rust `open_external_auth_url` command (enforces Rust-side host allowlist)
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_external_auth_url', { url: authUrl });
    return;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  // 2) Secondary: `@tauri-apps/plugin-opener` JS `openUrl` (scoped to https://accounts.google.com/**)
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

  throw new Error(
    `시스템 기본 브라우저(Chrome 등)에서 Google 로그인 창을 열지 못했습니다. (${
      errors[0] || '알 수 없는 오류'
    })`
  );
}

/**
 * Launches the one-click `[Google 계정으로 계속하기]` OAuth 2.0 + PKCE flow.
 * - On Android: uses Google's official Android Public OAuth custom URI scheme (`com.xl1004.xlbinder:/oauth2redirect`)
 *   without starting a `127.0.0.1` loopback listener and without requiring any `client_secret`.
 * - On Desktop (Windows/macOS/Linux): binds the ephemeral Rust loopback listener (`http://127.0.0.1:<port>`).
 */
export async function launchOneClickGoogleOAuthPkce(options?: {
  openExternalUrl?: (url: string) => Promise<void>;
  isNativeRuntime?: boolean;
  isAndroidRuntime?: boolean;
}): Promise<{
  authUrl: string;
  state: string;
  codeVerifier: string;
  redirectUri: string;
}> {
  const isAndroid = options?.isAndroidRuntime ?? isAndroidNativeRuntime();
  const config = getBuiltInGoogleOAuthConfig(undefined, { isAndroid });

  if (
    !options?.openExternalUrl &&
    !isRealGoogleClientIdConfigured(config.clientId)
  ) {
    throw new Error(
      'Google Cloud OAuth 클라이언트 ID가 아직 등록되지 않았습니다. 앱 내 설정에서 공개 클라이언트 ID를 등록해 주세요.'
    );
  }

  const hasTauriInternals =
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
  const isTauri = options?.isNativeRuntime ?? (hasTauriInternals || isAndroid);

  let redirectUri = isTauri ? config.nativeRedirectUri : config.webRedirectUri;

  // Desktop-only loopback listener (`http://127.0.0.1:<port>`).
  // Android MUST NOT use `127.0.0.1` loopback (deprecated on mobile and forces Desktop Client Secret requirement).
  if (!isAndroid && hasTauriInternals && !options?.openExternalUrl) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const loopbackUrl = await invoke<string>('start_oauth_loopback_listener');
      if (loopbackUrl && loopbackUrl.startsWith('http://127.0.0.1:')) {
        redirectUri = loopbackUrl;
      }
    } catch {
      const reversed = getReversedGoogleClientRedirectUri(config.clientId);
      if (reversed && !config.clientSecret) {
        redirectUri = reversed;
      }
    }
  }

  const stateNonce = `scriv_goog_${generateCsprngToken(24)}`;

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
 * Checks whether an incoming OAuth callback URL belongs to the Google PKCE flow.
 */
export function isGoogleOAuthCallbackUrl(callbackUrl: string): boolean {
  try {
    const parsed = new URL(callbackUrl);
    const state = parsed.searchParams.get('state') || '';
    if (state.startsWith('scriv_goog_')) {
      return true;
    }
    const storedState = readEphemeralOAuthValue(PKCE_STATE_KEY);
    if (storedState && state && constantTimeEqual(storedState, state)) {
      return true;
    }
  } catch {
    // ignore malformed URL
  }
  return false;
}

/**
 * Handles an incoming custom Deep Link (`com.xl1004.xlbinder:/oauth2redirect?code=...`,
 * `com.googleusercontent.apps.*:/oauth2redirect?code=...`, `scrivulysses://oauth/callback?code=...`)
 * or loopback callback URL (`http://127.0.0.1:<port>/?code=...`), enforces fail-closed CSRF `state`
 * validation, exchanges the Authorization Code + PKCE `code_verifier`, and persists the encrypted session.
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
    const desc = parsed.searchParams.get('error_description') || '';
    writeEphemeralOAuthValue(PKCE_STATE_KEY, null);
    writeEphemeralOAuthValue(PKCE_VERIFIER_KEY, null);
    writeEphemeralOAuthValue(PKCE_REDIRECT_URI_KEY, null);
    if (
      /custom\s*(uri\s*)?scheme/i.test(desc) ||
      /custom\s*(uri\s*)?scheme/i.test(errorParam)
    ) {
      throw new Error(
        'Google Cloud Console의 Android OAuth 클라이언트 설정 하단 [고급 설정(Advanced settings)]에서 [커스텀 URI 스킴 사용 설정(Enable custom URI scheme)]을 체크한 뒤 저장해 주세요.'
      );
    }
    throw new Error(
      `Google OAuth 승인이 거부되었습니다: ${sanitizeUpstreamErrorReason(
        desc || errorParam
      )}`
    );
  }

  const code = parsed.searchParams.get('code');
  if (!code) {
    return null;
  }

  // Deduplicate if both deep-link plugin and Android bridge deliver the same auth code
  if (lastConsumedAuthCode === code) {
    return loadGoogleAuthSession();
  }
  if (inFlightAuthCode === code && inFlightAuthCodePromise) {
    return inFlightAuthCodePromise;
  }

  // Fail-closed OAuth 2.0 CSRF `state` verification: both expected and returned state MUST exist and match.
  const expectedState = readEphemeralOAuthValue(PKCE_STATE_KEY);
  const returnedState = parsed.searchParams.get('state');
  if (
    !expectedState ||
    !returnedState ||
    !constantTimeEqual(expectedState, returnedState)
  ) {
    writeEphemeralOAuthValue(PKCE_STATE_KEY, null);
    writeEphemeralOAuthValue(PKCE_VERIFIER_KEY, null);
    writeEphemeralOAuthValue(PKCE_REDIRECT_URI_KEY, null);
    throw new Error(
      'OAuth 2.0 state 검증에 실패했습니다(CSRF 보호). 다시 로그인해 주세요.'
    );
  }

  const storedVerifier = readEphemeralOAuthValue(PKCE_VERIFIER_KEY);
  if (!storedVerifier) {
    writeEphemeralOAuthValue(PKCE_STATE_KEY, null);
    writeEphemeralOAuthValue(PKCE_REDIRECT_URI_KEY, null);
    throw new Error(
      'PKCE 검증 코드(code_verifier)가 만료되었거나 누락되었습니다. 다시 로그인해 주세요.'
    );
  }

  const isAndroidCallback = isAndroidPublicCustomSchemeRedirectUri(callbackUrl);
  const config = getBuiltInGoogleOAuthConfig(undefined, {
    isAndroid: isAndroidCallback || isAndroidNativeRuntime(),
  });
  const redirectUri =
    readEphemeralOAuthValue(PKCE_REDIRECT_URI_KEY) ||
    (isAndroidCallback
      ? `${parsed.protocol}${parsed.pathname}`
      : callbackUrl.startsWith('scrivulysses://')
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
          clientSecret: isAndroidCallback ? undefined : config.clientSecret,
          redirectUri,
          codeVerifier: storedVerifier,
        },
        fetchImpl
      );

      lastConsumedAuthCode = code;
      writeEphemeralOAuthValue(PKCE_STATE_KEY, null);
      writeEphemeralOAuthValue(PKCE_REDIRECT_URI_KEY, null);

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
 * On Android public custom URI scheme redirects (`com.xl1004.xlbinder:/oauth2redirect`),
 * omits `client_secret` completely (pure OAuth 2.0 Public Client + PKCE `code_verifier`).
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
  const verifier =
    params.codeVerifier ?? readEphemeralOAuthValue(PKCE_VERIFIER_KEY) ?? '';
  const isPublicMobileFlow =
    isAndroidPublicCustomSchemeRedirectUri(params.redirectUri) ||
    isAndroidNativeRuntime();
  const effectiveSecret = isPublicMobileFlow
    ? undefined
    : (params.clientSecret ?? getBuiltInGoogleOAuthConfig().clientSecret);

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
        '현재 데스크톱/웹 유형의 Google OAuth 클라이언트 ID가 설정되어 보안 비밀번호(Client Secret)를 요구하고 있습니다. 보안 비밀번호 없이 로그인하려면 Google Cloud Console에서 [Android] 유형의 OAuth 2.0 클라이언트 ID(패키지 이름: com.xl1004.xlbinder, SHA-1 지문, 고급 설정 → 커스텀 URI 스킴 사용 설정 체크)를 발급해 적용해 주세요.'
      );
    }
    throw new Error(
      sanitizeUpstreamApiError(
        response.status,
        errText,
        'OAuth 2.0 토큰 교환 실패'
      )
    );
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
    scope: data.scope ?? resolveConfiguredGoogleDriveScope(),
    email,
    clientId: params.clientId,
    clientSecret: effectiveSecret,
  };

  saveGoogleAuthSession(session);
  writeEphemeralOAuthValue(PKCE_VERIFIER_KEY, null);
  return session;
}

/**
 * Refreshes an expired or expiring access_token using the stored refresh_token.
 * Android public OAuth clients refresh using `client_id` + `refresh_token` only (zero `client_secret`).
 */
export async function refreshGoogleAccessToken(
  session: GoogleAuthSession,
  fetchImpl?: typeof fetch
): Promise<GoogleAuthSession> {
  const effectiveFetch = await resolvePlatformFetch(fetchImpl);
  const isAndroid = isAndroidNativeRuntime();
  const builtIn = getBuiltInGoogleOAuthConfig(undefined, { isAndroid });
  const effectiveClientId = session.clientId || builtIn.clientId;
  const effectiveSecret = isAndroid
    ? undefined
    : (session.clientSecret ?? builtIn.clientSecret);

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
    throw new Error(
      sanitizeUpstreamApiError(
        response.status,
        errText,
        '액세스 토큰 갱신 실패'
      )
    );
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
 * Background Silent Refresh Scheduler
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
  const requestedScope = resolveConfiguredGoogleDriveScope();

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
        scope: requestedScope,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(
              new Error(
                sanitizeUpstreamErrorReason(
                  resp.error_description ||
                    resp.error ||
                    'Google 권한 승인이 취소되었습니다.'
                )
              )
            );
            return;
          }
          resolve(resp);
        },
        error_callback: (err) => {
          reject(
            new Error(
              sanitizeUpstreamErrorReason(
                err.message || 'Google 로그인 팝업이 닫혔습니다.'
              )
            )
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
    scope: tokenResp.scope ?? requestedScope,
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
