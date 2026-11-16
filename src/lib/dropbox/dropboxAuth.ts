import { resolvePlatformFetch } from '../drive/googleAuth';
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

export const DROPBOX_SCOPES =
  'files.metadata.read files.content.read files.content.write';
export const DROPBOX_AUTH_ENDPOINT = 'https://www.dropbox.com/oauth2/authorize';
export const DROPBOX_TOKEN_ENDPOINT = 'https://api.dropboxapi.com/oauth2/token';
export const DROPBOX_REVOKE_ENDPOINT =
  'https://api.dropboxapi.com/2/auth/token/revoke';
export const DROPBOX_CURRENT_ACCOUNT_ENDPOINT =
  'https://api.dropboxapi.com/2/users/get_current_account';

export const DROPBOX_AUTH_STORAGE_KEY = VAULT_KEYS.DROPBOX_AUTH_SESSION;
export const DROPBOX_APP_KEY_STORAGE_KEY = 'binderxl-dropbox-app-key-v1';
const DROPBOX_PKCE_VERIFIER_KEY = 'binderxl-dropbox-pkce-verifier';
const DROPBOX_PKCE_STATE_KEY = 'binderxl-dropbox-pkce-state';
const DROPBOX_PKCE_REDIRECT_URI_KEY = 'binderxl-dropbox-pkce-redirect-uri';

export const DEFAULT_DROPBOX_DEEPLINK_REDIRECT_URI =
  'scrivulysses://oauth/callback';

export interface BuiltInDropboxOAuthConfig {
  appKey: string;
  nativeRedirectUri: string;
  webRedirectUri: string;
}

export interface DropboxAuthSession {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number; // epoch ms
  scope: string;
  accountId: string | null;
  email: string | null;
  appKey?: string;
}

let dropboxSilentRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let lastConsumedDropboxCode: string | null = null;
let inFlightDropboxCode: string | null = null;
let inFlightDropboxCodePromise: Promise<DropboxAuthSession | null> | null = null;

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

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createDropboxPkcePair(): Promise<{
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
 * Step 8 Section 2.1: Reads Dropbox OAuth 2.0 PKCE App Key configuration.
 * Honors runtime App Key saved in `localStorage` and falls back to `.env` (`VITE_DROPBOX_APP_KEY`).
 */
export function getBuiltInDropboxOAuthConfig(): BuiltInDropboxOAuthConfig {
  const env =
    (import.meta as unknown as { env?: Record<string, string> }).env ?? {};

  const storedAppKey = (
    readPublicStorage(DROPBOX_APP_KEY_STORAGE_KEY) || ''
  ).trim();
  const envAppKey = (env.VITE_DROPBOX_APP_KEY || '').trim();
  const appKey =
    storedAppKey && storedAppKey !== 'your-dropbox-app-key'
      ? storedAppKey
      : envAppKey === 'your-dropbox-app-key'
        ? ''
        : envAppKey;

  const nativeRedirectUri = (
    env.VITE_DROPBOX_OAUTH_REDIRECT_URI || DEFAULT_DROPBOX_DEEPLINK_REDIRECT_URI
  ).trim();

  const defaultWebOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/`
      : 'http://localhost:1420/';
  const webRedirectUri = (
    env.VITE_DROPBOX_WEB_REDIRECT_URI || defaultWebOrigin
  ).trim();

  return {
    appKey,
    nativeRedirectUri,
    webRedirectUri,
  };
}

export function isRealDropboxAppKeyConfigured(appKey?: string): boolean {
  const target = (appKey ?? getBuiltInDropboxOAuthConfig().appKey).trim();
  return Boolean(target && target !== 'your-dropbox-app-key');
}

export function loadSavedDropboxAppKey(): string {
  const stored = readPublicStorage(DROPBOX_APP_KEY_STORAGE_KEY);
  if (stored && stored.trim()) {
    return stored.trim();
  }
  return getBuiltInDropboxOAuthConfig().appKey;
}

export function saveDropboxAppKey(appKey: string): void {
  const trimmed = appKey.trim();
  writePublicStorage(DROPBOX_APP_KEY_STORAGE_KEY, trimmed || null);
}

export function loadDropboxAuthSession(): DropboxAuthSession | null {
  const raw = readVaultSecretSync(VAULT_KEYS.DROPBOX_AUTH_SESSION);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as DropboxAuthSession;
    if (parsed && typeof parsed.accessToken === 'string') {
      return parsed;
    }
  } catch {
    // ignore corrupted storage
  }
  return null;
}

export function saveDropboxAuthSession(session: DropboxAuthSession): void {
  writeVaultSecretSync(
    VAULT_KEYS.DROPBOX_AUTH_SESSION,
    JSON.stringify(session)
  );
}

export function stopDropboxSilentTokenRefresh(): void {
  if (dropboxSilentRefreshTimer !== null) {
    clearTimeout(dropboxSilentRefreshTimer);
    dropboxSilentRefreshTimer = null;
  }
}

export function clearDropboxAuthSession(): void {
  stopDropboxSilentTokenRefresh();
  lastConsumedDropboxCode = null;
  inFlightDropboxCode = null;
  inFlightDropboxCodePromise = null;
  writeVaultSecretSync(VAULT_KEYS.DROPBOX_AUTH_SESSION, null);
  writeEphemeralOAuthValue(DROPBOX_PKCE_VERIFIER_KEY, null);
  writeEphemeralOAuthValue(DROPBOX_PKCE_STATE_KEY, null);
  writeEphemeralOAuthValue(DROPBOX_PKCE_REDIRECT_URI_KEY, null);
}

/**
 * Revokes an active Dropbox OAuth 2.0 access token (`POST /2/auth/token/revoke`).
 * Swallows network errors so local logout never fails offline.
 */
export async function revokeDropboxAuthToken(
  tokenOrSession?: string | DropboxAuthSession | null,
  fetchImpl?: typeof fetch
): Promise<boolean> {
  const accessToken =
    typeof tokenOrSession === 'string'
      ? tokenOrSession.trim()
      : (() => {
          const target =
            tokenOrSession === undefined
              ? loadDropboxAuthSession()
              : tokenOrSession;
          return (target?.accessToken || '').trim();
        })();

  if (!accessToken) {
    return false;
  }

  try {
    const effectiveFetch = await resolvePlatformFetch(fetchImpl);
    const res = await effectiveFetch(DROPBOX_REVOKE_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function scheduleDropboxSilentTokenRefresh(
  onRefreshed?: (session: DropboxAuthSession) => void,
  fetchImpl?: typeof fetch
): void {
  stopDropboxSilentTokenRefresh();
  const session = loadDropboxAuthSession();
  if (!session || !session.refreshToken) {
    return;
  }

  const msUntilRefresh = Math.max(5_000, session.expiresAt - Date.now() - 120_000);

  dropboxSilentRefreshTimer = setTimeout(async () => {
    dropboxSilentRefreshTimer = null;
    const current = loadDropboxAuthSession();
    if (!current || !current.refreshToken) return;
    try {
      const next = await refreshDropboxAccessToken(current, fetchImpl);
      onRefreshed?.(next);
      scheduleDropboxSilentTokenRefresh(onRefreshed, fetchImpl);
    } catch {
      // Retry in 60s if temporarily offline
      dropboxSilentRefreshTimer = setTimeout(() => {
        scheduleDropboxSilentTokenRefresh(onRefreshed, fetchImpl);
      }, 60_000);
    }
  }, msUntilRefresh);
}

/**
 * Step 8 Section 2.2: Builds the Dropbox OAuth 2.0 PKCE authorization URL
 * (`https://www.dropbox.com/oauth2/authorize`, `token_access_type=offline`,
 * scopes: `files.metadata.read files.content.read files.content.write`).
 */
export async function buildDropboxOAuthAuthorizeUrl(params: {
  appKey: string;
  redirectUri: string;
  state?: string;
}): Promise<{ url: string; codeVerifier: string; state: string }> {
  const { codeVerifier, codeChallenge } = await createDropboxPkcePair();
  const effectiveState =
    params.state && params.state.trim().length > 0
      ? params.state.trim()
      : `scriv_dbx_${generateCsprngToken(24)}`;

  writeEphemeralOAuthValue(DROPBOX_PKCE_VERIFIER_KEY, codeVerifier);
  writeEphemeralOAuthValue(DROPBOX_PKCE_REDIRECT_URI_KEY, params.redirectUri);
  writeEphemeralOAuthValue(DROPBOX_PKCE_STATE_KEY, effectiveState);

  const query = new URLSearchParams({
    client_id: params.appKey,
    redirect_uri: params.redirectUri,
    response_type: 'code',
    token_access_type: 'offline',
    scope: DROPBOX_SCOPES,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state: effectiveState,
  });

  return {
    url: `${DROPBOX_AUTH_ENDPOINT}?${query.toString()}`,
    codeVerifier,
    state: effectiveState,
  };
}

function assertAllowedDropboxAuthorizeUrl(authUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(authUrl);
  } catch {
    throw new Error('유효하지 않은 Dropbox 인증 URL입니다.');
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'www.dropbox.com' ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    throw new Error('허용되지 않은 외부 인증 도메인입니다.');
  }
}

async function openDropboxSystemAuthBrowser(authUrl: string): Promise<void> {
  assertAllowedDropboxAuthorizeUrl(authUrl);
  const errors: string[] = [];

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_external_auth_url', { url: authUrl });
    return;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(authUrl);
    return;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(authUrl, 'inAppBrowser');
    return;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  throw new Error(
    `시스템 기본 브라우저에서 Dropbox 로그인 창을 열지 못했습니다. (${
      errors[0] || '알 수 없는 오류'
    })`
  );
}

/**
 * Step 8 Section 2.2: Launches one-click `[Dropbox 계정으로 계속하기]` PKCE flow.
 */
export async function launchOneClickDropboxOAuthPkce(options?: {
  openExternalUrl?: (url: string) => Promise<void>;
  isNativeRuntime?: boolean;
  appKeyOverride?: string;
}): Promise<{
  authUrl: string;
  state: string;
  codeVerifier: string;
  redirectUri: string;
}> {
  const config = getBuiltInDropboxOAuthConfig();
  const appKey = (options?.appKeyOverride ?? config.appKey).trim();

  if (!isRealDropboxAppKeyConfigured(appKey)) {
    throw new Error(
      'Dropbox App Key가 아직 설정되지 않았습니다. .env의 VITE_DROPBOX_APP_KEY에 등록하거나 앱 내 [Dropbox App Key 입력]에 입력해 주세요.'
    );
  }

  const hasTauriInternals =
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
  const isTauri = options?.isNativeRuntime ?? hasTauriInternals;

  const redirectUri = isTauri ? config.nativeRedirectUri : config.webRedirectUri;
  const stateNonce = `scriv_dbx_${generateCsprngToken(24)}`;

  const { url: authUrl, codeVerifier } = await buildDropboxOAuthAuthorizeUrl({
    appKey,
    redirectUri,
    state: stateNonce,
  });

  if (options?.openExternalUrl) {
    await options.openExternalUrl(authUrl);
  } else if (isTauri) {
    await openDropboxSystemAuthBrowser(authUrl);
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
 * Checks whether an incoming OAuth callback URL belongs to Dropbox PKCE flow
 * (via `scriv_dbx_` state prefix or matching pending `DROPBOX_PKCE_STATE_KEY`).
 */
export function isDropboxOAuthCallbackUrl(callbackUrl: string): boolean {
  try {
    const parsed = new URL(callbackUrl);
    const state = parsed.searchParams.get('state') || '';
    if (state.startsWith('scriv_dbx_')) {
      return true;
    }
    const storedState = readEphemeralOAuthValue(DROPBOX_PKCE_STATE_KEY);
    if (storedState && state && constantTimeEqual(storedState, state)) {
      return true;
    }
  } catch {
    // ignore malformed URL
  }
  return false;
}

/**
 * Optionally fetches Dropbox account email if `account_info.read` is permitted.
 * Never throws or blocks authentication when only file scopes are granted.
 */
export async function fetchDropboxAccountEmail(
  accessToken: string,
  fetchImpl?: typeof fetch
): Promise<string | null> {
  try {
    const effectiveFetch = await resolvePlatformFetch(fetchImpl);
    const res = await effectiveFetch(DROPBOX_CURRENT_ACCOUNT_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: 'null',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      email?: string;
      name?: { display_name?: string };
    };
    return json.email || json.name?.display_name || null;
  } catch {
    return null;
  }
}

/**
 * Exchanges a Dropbox OAuth 2.0 authorization code + PKCE `code_verifier`
 * for `access_token` and `refresh_token`.
 */
export async function exchangeDropboxAuthorizationCodeForTokens(
  params: {
    code: string;
    appKey: string;
    redirectUri: string;
    codeVerifier?: string;
  },
  fetchImpl?: typeof fetch
): Promise<DropboxAuthSession> {
  const effectiveFetch = await resolvePlatformFetch(fetchImpl);
  const verifier =
    params.codeVerifier ??
    readEphemeralOAuthValue(DROPBOX_PKCE_VERIFIER_KEY) ??
    '';

  const body = new URLSearchParams({
    code: params.code,
    grant_type: 'authorization_code',
    client_id: params.appKey,
    redirect_uri: params.redirectUri,
  });
  if (verifier) {
    body.set('code_verifier', verifier);
  }

  const response = await effectiveFetch(DROPBOX_TOKEN_ENDPOINT, {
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
        'Dropbox OAuth 2.0 토큰 교환 실패'
      )
    );
  }

  const data = (await response.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    account_id?: string;
  };

  const expiresInMs = (data.expires_in ?? 14_400) * 1000;
  const email = await fetchDropboxAccountEmail(
    data.access_token,
    effectiveFetch
  );

  const session: DropboxAuthSession = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt: Date.now() + expiresInMs,
    scope: data.scope ?? DROPBOX_SCOPES,
    accountId: data.account_id ?? null,
    email,
    appKey: params.appKey,
  };

  saveDropboxAuthSession(session);
  writeEphemeralOAuthValue(DROPBOX_PKCE_VERIFIER_KEY, null);
  return session;
}

/**
 * Handles an incoming Dropbox OAuth 2.0 PKCE callback URL (`scrivulysses://oauth/callback?code=...&state=scriv_dbx_...`
 * or web redirect URL), enforces fail-closed CSRF `state` verification, and persists the encrypted session.
 */
export async function completeDropboxOAuthCallbackUrl(
  callbackUrl: string,
  fetchImpl?: typeof fetch,
  onSilentRefresh?: (session: DropboxAuthSession) => void
): Promise<DropboxAuthSession | null> {
  let parsed: URL;
  try {
    parsed = new URL(callbackUrl);
  } catch {
    return null;
  }

  const errorParam = parsed.searchParams.get('error');
  if (errorParam) {
    const desc = parsed.searchParams.get('error_description');
    writeEphemeralOAuthValue(DROPBOX_PKCE_STATE_KEY, null);
    writeEphemeralOAuthValue(DROPBOX_PKCE_VERIFIER_KEY, null);
    writeEphemeralOAuthValue(DROPBOX_PKCE_REDIRECT_URI_KEY, null);
    throw new Error(
      `Dropbox OAuth 승인이 거부되었습니다: ${sanitizeUpstreamErrorReason(
        desc || errorParam
      )}`
    );
  }

  const code = parsed.searchParams.get('code');
  if (!code) {
    return null;
  }

  if (lastConsumedDropboxCode === code) {
    return loadDropboxAuthSession();
  }
  if (inFlightDropboxCode === code && inFlightDropboxCodePromise) {
    return inFlightDropboxCodePromise;
  }

  // Fail-closed OAuth 2.0 CSRF `state` verification
  const expectedState = readEphemeralOAuthValue(DROPBOX_PKCE_STATE_KEY);
  const returnedState = parsed.searchParams.get('state');
  if (
    !expectedState ||
    !returnedState ||
    !constantTimeEqual(expectedState, returnedState)
  ) {
    writeEphemeralOAuthValue(DROPBOX_PKCE_STATE_KEY, null);
    writeEphemeralOAuthValue(DROPBOX_PKCE_VERIFIER_KEY, null);
    writeEphemeralOAuthValue(DROPBOX_PKCE_REDIRECT_URI_KEY, null);
    throw new Error(
      'Dropbox OAuth 2.0 state 검증에 실패했습니다(CSRF 보호). 다시 로그인해 주세요.'
    );
  }

  const storedVerifier = readEphemeralOAuthValue(DROPBOX_PKCE_VERIFIER_KEY);
  if (!storedVerifier) {
    writeEphemeralOAuthValue(DROPBOX_PKCE_STATE_KEY, null);
    writeEphemeralOAuthValue(DROPBOX_PKCE_REDIRECT_URI_KEY, null);
    throw new Error(
      'Dropbox PKCE 검증 코드(code_verifier)가 만료되었거나 누락되었습니다. 다시 로그인해 주세요.'
    );
  }

  const config = getBuiltInDropboxOAuthConfig();
  const redirectUri =
    readEphemeralOAuthValue(DROPBOX_PKCE_REDIRECT_URI_KEY) ||
    (callbackUrl.startsWith('scrivulysses://')
      ? config.nativeRedirectUri
      : callbackUrl.startsWith('http://127.0.0.1:')
        ? `${parsed.protocol}//${parsed.host}`
        : config.webRedirectUri);

  inFlightDropboxCode = code;
  inFlightDropboxCodePromise = (async () => {
    try {
      const session = await exchangeDropboxAuthorizationCodeForTokens(
        {
          code,
          appKey: config.appKey,
          redirectUri,
          codeVerifier: storedVerifier,
        },
        fetchImpl
      );

      lastConsumedDropboxCode = code;
      writeEphemeralOAuthValue(DROPBOX_PKCE_STATE_KEY, null);
      writeEphemeralOAuthValue(DROPBOX_PKCE_REDIRECT_URI_KEY, null);

      scheduleDropboxSilentTokenRefresh(onSilentRefresh, fetchImpl);
      return session;
    } finally {
      inFlightDropboxCode = null;
      inFlightDropboxCodePromise = null;
    }
  })();

  return inFlightDropboxCodePromise;
}

/**
 * Step 8 Section 2.2: Refreshes an expired or expiring Dropbox access_token
 * using the stored `refresh_token` (`grant_type=refresh_token`).
 */
export async function refreshDropboxAccessToken(
  session: DropboxAuthSession,
  fetchImpl?: typeof fetch
): Promise<DropboxAuthSession> {
  const effectiveFetch = await resolvePlatformFetch(fetchImpl);
  const builtIn = getBuiltInDropboxOAuthConfig();
  const effectiveAppKey = (session.appKey || builtIn.appKey).trim();

  if (!session.refreshToken || !effectiveAppKey) {
    throw new Error(
      'Dropbox 리프레시 토큰이 없어 세션을 자동 갱신할 수 없습니다.'
    );
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
    client_id: effectiveAppKey,
  });

  const response = await effectiveFetch(DROPBOX_TOKEN_ENDPOINT, {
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
        'Dropbox 액세스 토큰 갱신 실패'
      )
    );
  }

  const data = (await response.json()) as {
    access_token: string;
    expires_in?: number;
  };

  const updated: DropboxAuthSession = {
    ...session,
    accessToken: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 14_400) * 1000,
    appKey: effectiveAppKey,
  };
  saveDropboxAuthSession(updated);
  return updated;
}

/**
 * Returns a valid Dropbox `access_token`, automatically refreshing via `refresh_token`
 * if expiring within 60 seconds.
 */
export async function ensureValidDropboxAccessToken(
  fetchImpl?: typeof fetch
): Promise<string> {
  const session = loadDropboxAuthSession();
  if (!session) {
    throw new Error('Dropbox 로그인 세션이 없습니다.');
  }

  const isExpiring = session.expiresAt - Date.now() < 60_000;
  if (!isExpiring) {
    return session.accessToken;
  }

  if (session.refreshToken) {
    const refreshed = await refreshDropboxAccessToken(session, fetchImpl);
    return refreshed.accessToken;
  }

  throw new Error(
    'Dropbox 액세스 토큰이 만료되었습니다. 다시 로그인해 주세요.'
  );
}
