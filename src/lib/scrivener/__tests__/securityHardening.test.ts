import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildGoogleOAuthAuthorizeUrl,
  clearGoogleAuthSession,
  completeGoogleOAuthCallbackUrl,
  exchangeAuthorizationCodeForTokens,
  getBuiltInGoogleOAuthConfig,
  GOOGLE_DRIVE_FILE_SCOPE,
  GoogleDriveApiClient,
  loadGoogleAuthSession,
  resolveConfiguredGoogleDriveScope,
  saveGoogleAuthSession,
  saveGoogleOAuthCredentials,
  setConfiguredGoogleDriveScopeMode,
} from '../../drive';
import {
  buildDropboxOAuthAuthorizeUrl,
  clearDropboxAuthSession,
  completeDropboxOAuthCallbackUrl,
  DropboxApiClient,
  loadDropboxAuthSession,
  saveDropboxAppKey,
  saveDropboxAuthSession,
} from '../../dropbox';
import {
  importCustomFontFile,
  isValidFontMagicBytes,
  MAX_CUSTOM_FONT_FILE_BYTES,
} from '../../fonts';
import {
  decryptVaultString,
  encryptVaultString,
  flushVaultWrites,
  hydrateCredentialVault,
  sanitizeUpstreamApiError,
  sanitizeUpstreamErrorReason,
} from '../../security/credentialVault';
import {
  DropboxStorageProvider,
  GoogleDriveStorageProvider,
  InMemoryLocalFsBackend,
  LocalFileSystemStorageProvider,
} from '../../storage';
import {
  assertSafeScrivenerUuid,
  getScrivenerPaths,
  isValidScrivenerUuid,
  MAX_SCRIVX_XML_BYTES,
  parseScrivx,
} from '../scrivxParser';
import { useScrivStore } from '../../../store/useScrivStore';

describe('Security Hardening Regression Suite (Items 1–10)', () => {
  const rootDir = path.resolve(__dirname, '../../../../');

  beforeEach(async () => {
    window.localStorage.clear();
    clearGoogleAuthSession();
    clearDropboxAuthSession();
    setConfiguredGoogleDriveScopeMode(null);
    await useScrivStore.getState().resetToMockProject();
  });

  it('Item 1: ignores VITE_GOOGLE_CLIENT_SECRET in frontend config and keeps .env ignored by Git', () => {
    const gitignore = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf-8');
    expect(gitignore).toContain('.env');
    expect(gitignore).toContain('!.env.example');

    const envExample = fs.readFileSync(
      path.join(rootDir, '.env.example'),
      'utf-8'
    );
    expect(envExample).not.toContain('GOCSPX-');

    const cfgWithInjectedEnv = getBuiltInGoogleOAuthConfig({
      VITE_GOOGLE_CLIENT_ID: '123456-public.apps.googleusercontent.com',
      VITE_GOOGLE_CLIENT_SECRET: 'GOCSPX-must-never-be-bundled',
    });
    expect(cfgWithInjectedEnv.clientId).toBe(
      '123456-public.apps.googleusercontent.com'
    );
    expect(cfgWithInjectedEnv.clientSecret).toBeUndefined();
  });

  it('Item 2: enforces strict CSP without unsafe-inline in script-src and least-privilege Tauri capabilities', () => {
    const tauriConf = JSON.parse(
      fs.readFileSync(path.join(rootDir, 'src-tauri/tauri.conf.json'), 'utf-8')
    ) as {
      app?: { security?: { csp?: string } };
    };
    const csp = tauriConf.app?.security?.csp ?? '';
    const scriptSrcDirective =
      csp
        .split(';')
        .map((d) => d.trim())
        .find((d) => d.startsWith('script-src')) ?? '';
    expect(scriptSrcDirective).toContain("script-src 'self'");
    expect(scriptSrcDirective).not.toContain("'unsafe-inline'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");

    const capRaw = fs.readFileSync(
      path.join(rootDir, 'src-tauri/capabilities/default.json'),
      'utf-8'
    );
    const cap = JSON.parse(capRaw) as {
      permissions: Array<
        | string
        | {
            identifier: string;
            allow?: Array<{ url?: string; path?: string }>;
          }
      >;
    };
    expect(cap.permissions).not.toContain('shell:allow-open');

    const openerPerm = cap.permissions.find(
      (p) => typeof p === 'object' && p.identifier === 'opener:allow-open-url'
    ) as { allow?: Array<{ url?: string }> } | undefined;
    const allowedUrls = (openerPerm?.allow ?? []).map((u) => u.url);
    expect(allowedUrls).not.toContain('https://**');
    expect(allowedUrls).not.toContain('http://**');
    expect(allowedUrls).toContain('https://accounts.google.com/**');
    expect(allowedUrls).toContain('https://www.dropbox.com/**');

    const fsScopePerm = cap.permissions.find(
      (p) => typeof p === 'object' && p.identifier === 'fs:scope'
    ) as { allow?: Array<{ path?: string }> } | undefined;
    const allowedPaths = (fsScopePerm?.allow ?? []).map((p) => p.path);
    expect(allowedPaths).not.toContain('**');
    expect(allowedPaths).not.toContain('$HOME/**');
  });

  it('Item 3: blocks Path Traversal & entity expansion via malicious .scrivx UUIDs across parser and all storage providers', async () => {
    expect(isValidScrivenerUuid('B1000000-0000-4000-8000-000000000101')).toBe(
      true
    );
    expect(isValidScrivenerUuid('42')).toBe(true);
    expect(isValidScrivenerUuid('../../etc/passwd')).toBe(false);
    expect(isValidScrivenerUuid('..\\..\\Windows\\System32')).toBe(false);
    expect(isValidScrivenerUuid('.')).toBe(false);
    expect(isValidScrivenerUuid('..')).toBe(false);
    expect(isValidScrivenerUuid('UUID/sub')).toBe(false);

    expect(() => assertSafeScrivenerUuid('../../outside')).toThrow();
    expect(() => getScrivenerPaths('Book.scriv', '../../outside')).toThrow();

    const traversalXml = `<?xml version="1.0" encoding="UTF-8"?>
<ScrivenerProject Version="2.0">
  <Binder>
    <BinderItem UUID="../../outside" Type="Text">
      <Title>Exploit</Title>
    </BinderItem>
  </Binder>
</ScrivenerProject>`;
    expect(() => parseScrivx(traversalXml)).toThrow(/UUID/);

    const xxeXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
<ScrivenerProject Version="2.0"><Binder></Binder></ScrivenerProject>`;
    expect(() => parseScrivx(xxeXml)).toThrow(/DOCTYPE|ENTITY/);

    // Local provider traversal block
    const disk = new InMemoryLocalFsBackend();
    const localProvider = new LocalFileSystemStorageProvider(disk);
    await expect(
      localProvider.deleteDoc('/projects/Book.scriv', '../..')
    ).rejects.toThrow();
    await expect(
      localProvider.readDoc('/projects/Book.scriv', '../../secret')
    ).rejects.toThrow();

    // Dropbox provider & API traversal / root delete block
    const dbxClient = new DropboxApiClient({
      getAccessToken: async () => 'dbx-token',
      fetchImpl: vi.fn(async () => new Response('{}', { status: 200 })),
    });
    const dbxProvider = new DropboxStorageProvider(dbxClient);
    await expect(
      dbxProvider.deleteDoc('/Apps/Book.scriv', '../..')
    ).rejects.toThrow();
    await expect(dbxClient.deletePath('/')).rejects.toThrow();
    await expect(dbxClient.deletePath('/TopLevelFolder')).rejects.toThrow();

    // Google Drive provider & API root delete block
    const driveClient = new GoogleDriveApiClient({
      getAccessToken: async () => 'drive-token',
      fetchImpl: vi.fn(async () => new Response('{}', { status: 200 })),
    });
    const driveProvider = new GoogleDriveStorageProvider(driveClient);
    await expect(
      driveProvider.deleteDoc('proj-folder-id', '../../bad')
    ).rejects.toThrow();
    await expect(driveClient.deleteFile('root')).rejects.toThrow();
  });

  it('Item 4: enforces fail-closed OAuth 2.0 CSRF state validation and CSPRNG PKCE nonces for Google and Dropbox', async () => {
    // 1) Unsolicited callback without prior login initiation (expectedState is null) -> MUST reject!
    await expect(
      completeGoogleOAuthCallbackUrl(
        'scrivulysses://oauth/callback?code=attacker_code_1&state=attacker_state'
      )
    ).rejects.toThrow(/state/);

    // 2) Initiated Google login, but callback omits `state` -> MUST reject!
    const googAuth = await buildGoogleOAuthAuthorizeUrl({
      clientId: '123456-test.apps.googleusercontent.com',
      redirectUri: 'scrivulysses://oauth/callback',
    });
    expect(googAuth.url).not.toContain('include_granted_scopes');
    expect(googAuth.state.startsWith('scriv_goog_')).toBe(true);
    expect(googAuth.state.length).toBeGreaterThan(25);

    await expect(
      completeGoogleOAuthCallbackUrl(
        'scrivulysses://oauth/callback?code=attacker_code_2'
      )
    ).rejects.toThrow(/state/);

    // 3) Initiated Dropbox login, but callback has mismatched or missing `state` -> MUST reject!
    saveDropboxAppKey('dbx-real-app-key');
    const dbxAuth = await buildDropboxOAuthAuthorizeUrl({
      appKey: 'dbx-real-app-key',
      redirectUri: 'scrivulysses://oauth/callback',
    });
    expect(dbxAuth.state.startsWith('scriv_dbx_')).toBe(true);

    await expect(
      completeDropboxOAuthCallbackUrl(
        'scrivulysses://oauth/callback?code=attacker_dbx_code'
      )
    ).rejects.toThrow(/state/);
  });

  it('Item 5: stores OAuth tokens & client secret only in AES-256-GCM vault (never plaintext localStorage), supports drive.file scope, and revokes tokens on logout', async () => {
    // AES-256-GCM round-trip check
    const cipherPayload = await encryptVaultString('super-secret-refresh-token');
    expect(cipherPayload).not.toContain('super-secret-refresh-token');
    expect(await decryptVaultString(cipherPayload)).toBe(
      'super-secret-refresh-token'
    );

    // Save credentials & sessions -> verify zero plaintext tokens/secrets exist anywhere in window.localStorage
    saveGoogleOAuthCredentials({
      clientId: '777-vault.apps.googleusercontent.com',
      clientSecret: 'GOCSPX-vault-protected-secret',
    });
    saveGoogleAuthSession({
      mode: 'oauth',
      accessToken: 'ya29.vault-access-token-secret',
      refreshToken: '1//vault-refresh-token-secret',
      expiresAt: Date.now() + 3600_000,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
      email: 'vault@binderxl.io',
    });
    saveDropboxAuthSession({
      accessToken: 'sl.vault-dropbox-secret-token',
      refreshToken: 'dbx-vault-refresh-secret',
      expiresAt: Date.now() + 3600_000,
      scope: 'files.content.write',
      accountId: 'dbid:123',
      email: 'vault@dropbox.io',
    });
    await flushVaultWrites();

    const allLocalStorageDump = JSON.stringify(window.localStorage);
    expect(allLocalStorageDump).not.toContain('GOCSPX-vault-protected-secret');
    expect(allLocalStorageDump).not.toContain('ya29.vault-access-token-secret');
    expect(allLocalStorageDump).not.toContain('1//vault-refresh-token-secret');
    expect(allLocalStorageDump).not.toContain('sl.vault-dropbox-secret-token');
    expect(allLocalStorageDump).not.toContain('dbx-vault-refresh-secret');

    // Hydrate from encrypted IndexedDB vault and verify restoration
    await hydrateCredentialVault();
    expect(loadGoogleAuthSession()?.accessToken).toBe(
      'ya29.vault-access-token-secret'
    );
    expect(loadDropboxAuthSession()?.accessToken).toBe(
      'sl.vault-dropbox-secret-token'
    );

    // Verify configurable least-privilege drive.file scope
    setConfiguredGoogleDriveScopeMode('drive.file');
    expect(resolveConfiguredGoogleDriveScope()).toBe(GOOGLE_DRIVE_FILE_SCOPE);

    // Verify server-side token revocation on disconnectGoogleDrive / disconnectDropbox
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response('', { status: 200 }));
    try {
      useScrivStore.getState().disconnectGoogleDrive();
      useScrivStore.getState().disconnectDropbox();
      await new Promise((r) => setTimeout(r, 20));

      const calledUrls = fetchSpy.mock.calls.map((c) => String(c[0]));
      expect(calledUrls).toContain('https://oauth2.googleapis.com/revoke');
      expect(calledUrls).toContain(
        'https://api.dropboxapi.com/2/auth/token/revoke'
      );
      expect(loadGoogleAuthSession()).toBeNull();
      expect(loadDropboxAuthSession()).toBeNull();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('Items 6, 7 & 8: hardens Rust loopback server, Android Manifest, and GitHub Actions supply-chain configuration', () => {
    const rustLib = fs.readFileSync(
      path.join(rootDir, 'src-tauri/src/lib.rs'),
      'utf-8'
    );
    expect(rustLib).toContain('active_generation: Arc<AtomicU64>');
    expect(rustLib).toContain('package=com.xl1004.xlbinder');
    expect(rustLib).toContain('X-Content-Type-Options: nosniff');
    expect(rustLib).toContain('authorize_local_scriv_directory');

    const manifestPerms = fs.readFileSync(
      path.join(rootDir, 'src-tauri/android-manifest.permissions.xml'),
      'utf-8'
    );
    expect(manifestPerms).not.toContain('MANAGE_EXTERNAL_STORAGE');
    expect(manifestPerms).not.toContain('requestLegacyExternalStorage');
    expect(manifestPerms).toContain('android:allowBackup="false"');

    const workflow = fs.readFileSync(
      path.join(rootDir, '.github/workflows/build-android-apk.yml'),
      'utf-8'
    );
    expect(workflow).toContain('contents: read');
    expect(workflow).toContain('sha256sum -c -');
    expect(workflow).not.toContain('VITE_GOOGLE_CLIENT_SECRET');
    expect(workflow).not.toContain('binderxl1234');
    expect(workflow).toContain('--ks-pass env:KS_PASS');

    // Every `uses:` step in workflow must be pinned to a 40-hex commit SHA
    const usesLines = workflow
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith('uses:') || l.startsWith('- uses:'));
    expect(usesLines.length).toBeGreaterThanOrEqual(7);
    for (const line of usesLines) {
      expect(line).toMatch(/@[0-9a-f]{40}\b/);
    }
  });

  it('Item 10: enforces custom font size/magic-byte validation, XML size limits, and upstream API error sanitization', async () => {
    expect(MAX_CUSTOM_FONT_FILE_BYTES).toBe(30 * 1024 * 1024);
    expect(MAX_SCRIVX_XML_BYTES).toBe(15 * 1024 * 1024);

    // Reject disguised HTML/executable bytes renamed to .ttf
    const fakeFontBytes = new TextEncoder().encode(
      '<html><script>alert(1)</script></html>'
    );
    expect(isValidFontMagicBytes(fakeFontBytes.buffer)).toBe(false);
    const disguisedFont = new File([fakeFontBytes], 'Malicious.ttf', {
      type: 'font/ttf',
    });
    await expect(importCustomFontFile(disguisedFont)).rejects.toThrow(
      /유효하지 않거나 손상된 폰트/
    );

    // Reject oversized font via File size metadata without allocating 31MB in test RAM
    const oversizedFile = new File(
      [new Uint8Array([0x00, 0x01, 0x00, 0x00])],
      'HugeFont.ttf',
      { type: 'font/ttf' }
    );
    Object.defineProperty(oversizedFile, 'size', {
      value: MAX_CUSTOM_FONT_FILE_BYTES + 1024,
    });
    await expect(importCustomFontFile(oversizedFile)).rejects.toThrow(/30MB/);

    // Sanitize raw upstream API error bodies (redact tokens/secrets, strip HTML, cap length)
    const rawUpstream =
      '<html><body>Error: invalid token ya29.A0ARrdaM_secret_leak and secret GOCSPX-topsecret12345</body></html>';
    const sanitized = sanitizeUpstreamApiError(
      401,
      rawUpstream,
      'OAuth 인증 실패'
    );
    expect(sanitized).not.toContain('ya29.A0ARrdaM_secret_leak');
    expect(sanitized).not.toContain('GOCSPX-topsecret12345');
    expect(sanitized).not.toContain('<html>');
    const reasonSanitized = sanitizeUpstreamErrorReason(rawUpstream);
    expect(reasonSanitized).not.toContain('ya29.A0ARrdaM_secret_leak');
    expect(reasonSanitized).not.toContain('GOCSPX-topsecret12345');
    expect(reasonSanitized).not.toContain('<html>');

    const failingFetch: typeof fetch = async () =>
      new Response(rawUpstream, { status: 400 });
    await expect(
      exchangeAuthorizationCodeForTokens(
        {
          code: 'bad-code',
          clientId: 'client-id',
          redirectUri: 'http://localhost:1420/',
          codeVerifier: 'verifier',
        },
        failingFetch
      )
    ).rejects.satisfy((err: Error) => {
      return (
        !err.message.includes('ya29.A0ARrdaM_secret_leak') &&
        !err.message.includes('GOCSPX-topsecret12345') &&
        !err.message.includes('<html>')
      );
    });
  });
});
