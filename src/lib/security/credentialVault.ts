import { openDB, DBSchema, IDBPDatabase } from 'idb';

const VAULT_BINDING_STORAGE_KEY = 'binderxl-vault-binding-v1';
const VAULT_DB_NAME = 'binderxl-security-vault-v1';
const VAULT_DB_VERSION = 1;
const MASTER_KEY_ID = 'master-aes-gcm-v1';

export const VAULT_KEYS = {
  GOOGLE_AUTH_SESSION: 'google_auth_session_v1',
  GOOGLE_CLIENT_SECRET: 'google_client_secret_v1',
  DROPBOX_AUTH_SESSION: 'dropbox_auth_session_v1',
} as const;

const LEGACY_PLAINTEXT_LOCALSTORAGE_MAP: Record<string, string> = {
  'binderxl-google-auth-v1': VAULT_KEYS.GOOGLE_AUTH_SESSION,
  'binderxl-google-client-secret-v1': VAULT_KEYS.GOOGLE_CLIENT_SECRET,
  'binderxl-dropbox-auth-v1': VAULT_KEYS.DROPBOX_AUTH_SESSION,
};

interface SecurityVaultDB extends DBSchema {
  keys: {
    key: string;
    value: CryptoKey;
  };
  entries: {
    key: string;
    value: string;
  };
}

let vaultDbPromise: Promise<IDBPDatabase<SecurityVaultDB>> | null = null;
let fallbackProcessCryptoKeyPromise: Promise<CryptoKey> | null = null;
const fallbackEncryptedBlobs = new Map<string, string>();

let activeBindingId: string | null = null;
const activePlaintextCache = new Map<string, string>();
const ephemeralSessionCache = new Map<string, string>();
let pendingPersistenceChain: Promise<void> = Promise.resolve();

function isTauriNativeRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(encoded: string): Uint8Array {
  const padded = encoded
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(encoded.length / 4) * 4, '=');
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Generates a cryptographically strong URL-safe token using Web Crypto CSPRNG.
 * Never falls back to `Math.random()`.
 */
export function generateCsprngToken(byteLength = 24): string {
  if (
    typeof crypto === 'undefined' ||
    typeof crypto.getRandomValues !== 'function'
  ) {
    throw new Error(
      '암호학적으로 안전한 난수 생성기(crypto.getRandomValues)를 사용할 수 없는 환경입니다.'
    );
  }
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

/**
 * Constant-time string comparison to prevent timing side-channels on OAuth `state` verification.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Redacts tokens/secrets, strips HTML/control chars, and caps length on arbitrary error strings.
 */
export function sanitizeUpstreamErrorReason(input: string): string {
  return String(input || '')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\bya29\.[A-Za-z0-9._-]+/g, '[REDACTED_TOKEN]')
    .replace(/\b1\/\/[A-Za-z0-9._-]+/g, '[REDACTED_REFRESH_TOKEN]')
    .replace(/\bGOCSPX-[A-Za-z0-9._-]+/g, '[REDACTED_SECRET]')
    .replace(/\bsl\.[A-Za-z0-9._-]+/g, '[REDACTED_DROPBOX_TOKEN]')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

/**
 * Redacts tokens/secrets and extracts a concise, safe diagnostic summary from upstream HTTP errors
 * so raw server payloads or credentials are never rendered in UI error banners.
 */
export function sanitizeUpstreamApiError(
  status: number,
  rawBody: string,
  contextLabel: string
): string {
  let conciseReason = '';
  const trimmed = String(rawBody || '').trim();

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?:
          | string
          | {
              message?: string;
              status?: string;
              code?: number;
              '.tag'?: string;
            };
        error_description?: string;
        error_summary?: string;
      };
      if (typeof parsed.error_summary === 'string' && parsed.error_summary) {
        conciseReason = parsed.error_summary;
      } else if (
        typeof parsed.error_description === 'string' &&
        parsed.error_description
      ) {
        conciseReason =
          typeof parsed.error === 'string'
            ? `${parsed.error}: ${parsed.error_description}`
            : parsed.error_description;
      } else if (typeof parsed.error === 'string') {
        conciseReason = parsed.error;
      } else if (parsed.error && typeof parsed.error === 'object') {
        conciseReason =
          parsed.error.message ||
          parsed.error['.tag'] ||
          parsed.error.status ||
          '';
      }
    } catch {
      // Not valid JSON; fall through to generic status summary
    }
  }

  const safeReason = sanitizeUpstreamErrorReason(conciseReason);
  if (safeReason) {
    return `${contextLabel} (${status}): ${safeReason}`;
  }
  return `${contextLabel} (HTTP ${status})`;
}

function readLocalBindingId(): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(VAULT_BINDING_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeLocalBindingId(id: string | null): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (id === null) {
        window.localStorage.removeItem(VAULT_BINDING_STORAGE_KEY);
      } else {
        window.localStorage.setItem(VAULT_BINDING_STORAGE_KEY, id);
      }
    }
  } catch {
    // ignore storage errors
  }
}

function clearSessionStorageByPrefix(prefix: string): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(prefix)) {
          window.sessionStorage.removeItem(k);
        }
      }
    }
  } catch {
    // ignore
  }
}

function migrateAndPurgeLegacyPlaintextLocalStorage(): Map<string, string> {
  const migrated = new Map<string, string>();
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return migrated;
    }
    for (const [legacyKey, vaultKey] of Object.entries(
      LEGACY_PLAINTEXT_LOCALSTORAGE_MAP
    )) {
      const legacyVal = window.localStorage.getItem(legacyKey);
      if (legacyVal !== null) {
        window.localStorage.removeItem(legacyKey);
        if (legacyVal.trim().length > 0) {
          migrated.set(vaultKey, legacyVal);
        }
      }
    }
  } catch {
    // ignore storage access errors
  }
  return migrated;
}

function syncBindingState(createIfMissing: boolean): void {
  const storedBinding = readLocalBindingId();
  if (!storedBinding) {
    // Storage was cleared (e.g., first boot, explicit wipe, or test `localStorage.clear()`)
    if (activeBindingId !== null) {
      activePlaintextCache.clear();
      ephemeralSessionCache.clear();
      fallbackEncryptedBlobs.clear();
      clearSessionStorageByPrefix('binderxl-oauth-ephemeral:');
      activeBindingId = null;
    }
    const migrated = migrateAndPurgeLegacyPlaintextLocalStorage();
    if (migrated.size > 0 || createIfMissing) {
      const nextId = `bxlv1_${generateCsprngToken(16)}`;
      activeBindingId = nextId;
      writeLocalBindingId(nextId);
      for (const [k, v] of migrated.entries()) {
        activePlaintextCache.set(k, v);
        enqueueVaultWrite(k, v);
      }
    }
    return;
  }

  if (activeBindingId !== storedBinding) {
    activePlaintextCache.clear();
    ephemeralSessionCache.clear();
    activeBindingId = storedBinding;
  }

  const migrated = migrateAndPurgeLegacyPlaintextLocalStorage();
  for (const [k, v] of migrated.entries()) {
    activePlaintextCache.set(k, v);
    enqueueVaultWrite(k, v);
  }
}

function getVaultIdb(): Promise<IDBPDatabase<SecurityVaultDB>> {
  if (!vaultDbPromise) {
    vaultDbPromise = openDB<SecurityVaultDB>(VAULT_DB_NAME, VAULT_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('keys')) {
          db.createObjectStore('keys');
        }
        if (!db.objectStoreNames.contains('entries')) {
          db.createObjectStore('entries');
        }
      },
    });
  }
  return vaultDbPromise;
}

async function getOrCreateVaultMasterKey(): Promise<CryptoKey> {
  if (isIndexedDbAvailable()) {
    try {
      const db = await getVaultIdb();
      const existing = await db.get('keys', MASTER_KEY_ID);
      if (existing) {
        return existing;
      }
      const generated = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false, // non-extractable key
        ['encrypt', 'decrypt']
      );
      await db.put('keys', generated, MASTER_KEY_ID);
      return generated;
    } catch {
      // Fall back to process-scoped non-extractable key
    }
  }

  if (!fallbackProcessCryptoKeyPromise) {
    fallbackProcessCryptoKeyPromise = crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }
  return fallbackProcessCryptoKeyPromise;
}

export async function encryptVaultString(plaintext: string): Promise<string> {
  const key = await getOrCreateVaultMasterKey();
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  return `v1:${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(cipherBuf))}`;
}

export async function decryptVaultString(
  payload: string
): Promise<string | null> {
  if (!payload.startsWith('v1:')) return null;
  const dotIdx = payload.indexOf('.', 3);
  if (dotIdx === -1) return null;
  try {
    const iv = base64UrlToBytes(payload.slice(3, dotIdx));
    const cipherBytes = base64UrlToBytes(payload.slice(dotIdx + 1));
    const key = await getOrCreateVaultMasterKey();
    const ivBuf = iv.buffer.slice(
      iv.byteOffset,
      iv.byteOffset + iv.byteLength
    ) as ArrayBuffer;
    const dataBuf = cipherBytes.buffer.slice(
      cipherBytes.byteOffset,
      cipherBytes.byteOffset + cipherBytes.byteLength
    ) as ArrayBuffer;
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBuf },
      key,
      dataBuf
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
}

async function persistEncryptedBlob(
  vaultKey: string,
  encryptedPayload: string | null
): Promise<void> {
  if (isTauriNativeRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      if (encryptedPayload === null) {
        await invoke('vault_delete_entry', { key: vaultKey });
      } else {
        await invoke('vault_write_entry', {
          key: vaultKey,
          value: encryptedPayload,
        });
      }
      return;
    } catch {
      // Fall through to IndexedDB encrypted store if Tauri command unavailable
    }
  }

  if (isIndexedDbAvailable()) {
    try {
      const db = await getVaultIdb();
      if (encryptedPayload === null) {
        await db.delete('entries', vaultKey);
      } else {
        await db.put('entries', encryptedPayload, vaultKey);
      }
      return;
    } catch {
      // Fall through to in-memory encrypted map
    }
  }

  if (encryptedPayload === null) {
    fallbackEncryptedBlobs.delete(vaultKey);
  } else {
    fallbackEncryptedBlobs.set(vaultKey, encryptedPayload);
  }
}

async function readEncryptedBlob(vaultKey: string): Promise<string | null> {
  if (isTauriNativeRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const val = await invoke<string | null>('vault_read_entry', {
        key: vaultKey,
      });
      if (val) return val;
    } catch {
      // Fall through to IndexedDB
    }
  }

  if (isIndexedDbAvailable()) {
    try {
      const db = await getVaultIdb();
      const val = await db.get('entries', vaultKey);
      if (val) return val;
    } catch {
      // Fall through
    }
  }

  return fallbackEncryptedBlobs.get(vaultKey) ?? null;
}

function enqueueVaultWrite(vaultKey: string, plaintext: string | null): void {
  const task = async () => {
    if (plaintext === null) {
      await persistEncryptedBlob(vaultKey, null);
      return;
    }
    const encrypted = await encryptVaultString(plaintext);
    await persistEncryptedBlob(vaultKey, encrypted);
  };
  pendingPersistenceChain = pendingPersistenceChain.then(task, task);
}

/**
 * Synchronously reads a decrypted secret/session from the active vault cache
 * (automatically purging/migrating any legacy plaintext `localStorage` entry).
 */
export function readVaultSecretSync(vaultKey: string): string | null {
  syncBindingState(false);
  return activePlaintextCache.get(vaultKey) ?? null;
}

/**
 * Updates the active vault cache synchronously and encrypts + persists asynchronously
 * via AES-256-GCM (never storing secrets or tokens in `window.localStorage`).
 */
export function writeVaultSecretSync(
  vaultKey: string,
  plaintext: string | null
): void {
  if (plaintext === null || plaintext.length === 0) {
    syncBindingState(false);
    activePlaintextCache.delete(vaultKey);
    enqueueVaultWrite(vaultKey, null);
    return;
  }

  syncBindingState(true);
  activePlaintextCache.set(vaultKey, plaintext);
  enqueueVaultWrite(vaultKey, plaintext);
}

/**
 * Flushes any pending asynchronous AES-256-GCM vault writes (useful in tests and shutdown).
 */
export async function flushVaultWrites(): Promise<void> {
  await pendingPersistenceChain;
}

/**
 * Hydrates all encrypted credentials from Tauri native storage / IndexedDB into memory on app startup.
 */
export async function hydrateCredentialVault(): Promise<void> {
  await pendingPersistenceChain;
  syncBindingState(false);

  const keysToLoad = Object.values(VAULT_KEYS);
  let loadedAny = false;

  for (const key of keysToLoad) {
    if (activePlaintextCache.has(key)) {
      continue;
    }
    const encrypted = await readEncryptedBlob(key);
    if (!encrypted) continue;
    const decrypted = await decryptVaultString(encrypted);
    if (decrypted !== null) {
      activePlaintextCache.set(key, decrypted);
      loadedAny = true;
    }
  }

  if (loadedAny && !readLocalBindingId()) {
    const nextId = `bxlv1_${generateCsprngToken(16)}`;
    activeBindingId = nextId;
    writeLocalBindingId(nextId);
  }
}

/**
 * Stores short-lived PKCE verifier/state/redirect metadata in `sessionStorage` (never `localStorage`),
 * automatically invalidating if the session binding was cleared.
 */
export function readEphemeralOAuthValue(name: string): string | null {
  syncBindingState(false);
  // Purge any legacy localStorage copy
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(name);
    }
  } catch {
    // ignore
  }

  const namespaced = `binderxl-oauth-ephemeral:${name}`;
  try {
    if (
      activeBindingId &&
      typeof window !== 'undefined' &&
      window.sessionStorage
    ) {
      const fromSession = window.sessionStorage.getItem(namespaced);
      if (fromSession !== null) {
        return fromSession;
      }
    }
  } catch {
    // ignore
  }
  return ephemeralSessionCache.get(namespaced) ?? null;
}

export function writeEphemeralOAuthValue(
  name: string,
  value: string | null
): void {
  const namespaced = `binderxl-oauth-ephemeral:${name}`;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(name);
    }
  } catch {
    // ignore
  }

  if (value === null) {
    syncBindingState(false);
    ephemeralSessionCache.delete(namespaced);
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.removeItem(namespaced);
      }
    } catch {
      // ignore
    }
    return;
  }

  syncBindingState(true);
  ephemeralSessionCache.set(namespaced, value);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(namespaced, value);
    }
  } catch {
    // ignore
  }
}
