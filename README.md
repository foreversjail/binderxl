# BinderXL

BinderXL is a writing app for Windows and Android that opens and edits existing Scrivener 3 projects in place. It brings the same drafts, binder hierarchy, synopses, and notes to desktop, tablet, and phone, with direct local access and optional Google Drive or Dropbox sync.

**Stack** · Tauri 2 and Rust · React and TypeScript · CodeMirror 6 · Zustand and IndexedDB · Vitest

## Engineering highlights

### Editing Scrivener files in place

The `.scrivx` parser edits the existing XML DOM. Adding, moving, or restoring binder items keeps their UUID-based file layout and preserves unrelated project metadata such as compile settings and collections. Body text, synopses, and notes live under `Files/Data/<UUID>/` as `content.rtf`, `synopsis.txt`, and `notes.rtf`. [XML parser and binder operations](src/lib/scrivener/scrivxParser.ts)

Windows-authored Korean RTF can contain both CP949 byte escapes and signed Unicode escapes. The codec handles both and removes internal Scrivener markup from the editor text while preserving user-authored compile placeholders. Bold, italic, and underline are represented as text ranges that CodeMirror maps through edits, then serialized back into RTF. These three marks define the scope of rich-text editing. [RTF codec](src/lib/scrivener/rtfCodec.ts) · [CodeMirror formatting extension](src/lib/editor/inlineFormatExtension.ts)

### Offline edits and conflict recovery

IndexedDB stores project data and a queue of pending edits, so a cached project can be reopened offline. The app flushes edits to the local cache on lifecycle events and waits for the flush before closing the desktop window. Automatic saves to the selected storage backend run on a configurable schedule and can be turned off. [IndexedDB schema](src/lib/db.ts) · [Lifecycle hook](src/hooks/useLifecycleEmergencyFlush.ts)

Google Drive and Dropbox sync compare remote modification timestamps with the cached baseline before overwriting a file. On a conflict, the writer can keep a separate copy of a draft, use the remote version, or explicitly overwrite it. Structural writes retain up to five `.scrivx` backups across all three storage backends. [Google Drive sync](src/lib/drive/syncEngine.ts) · [Dropbox sync](src/lib/dropbox/dropboxSyncEngine.ts)

### Native storage and OAuth

Local, Drive, and Dropbox adapters share a `StorageProvider` contract for project and document I/O. Android opens local directories through the Storage Access Framework and persists access to the selected tree for reopening. Native authorization uses PKCE and validates callback state. The Android Google account flow uses a public client, and the credential store encrypts saved OAuth sessions with AES-GCM. The parser rejects XML entity declarations and validates document UUIDs before file operations derive paths from them. [Storage contract](src/lib/storage/types.ts) · [Android folder access](src/lib/storage/localFileSystemProvider.ts) · [Google OAuth](src/lib/drive/googleAuth.ts) · [Credential storage](src/lib/security/credentialVault.ts)

## Product decisions

- A cloud-backed Android folder could expose the binder XML while leaving its manuscript files unreadable through the local picker. I required local-only directory selection and kept cloud projects accessible through their dedicated adapters. [Local picker](src/lib/storage/localFileSystemProvider.ts)
- I limited the editor to three inline marks and put their controls in a toolbar that appears on text selection. The writing view also accounts for the phone keyboard in typewriter scrolling. [Editor](src/components/PlainTextProseEditor.tsx)
- To support drafting alongside research, I prioritized project-wide search across titles, body text, synopses, and notes, plus side-by-side or stacked editors on wider screens. [Project search](src/utils/projectSearch.ts) · [Split editor](src/components/EditorPane.tsx)
- I treated Korean as a writing workflow as well as an interface language. The Korean and English UI settings offer different font lists, and adjustable first-line indentation and paragraph spacing live in the editor theme. [Font selection](src/lib/fonts.ts) · [Theme settings](src/store/useThemeStudioStore.ts)

## Run locally

Use Node.js 22 and the native toolchain for your target. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

```sh
npm ci
npm test
npm run build
npm run tauri:dev
```

In the Windows app, open a local `.scriv` folder to try the core workflow without an account. To configure cloud sign-in, copy `.env.example` to `.env.local` and fill in the relevant public client ID or app key and redirect settings. Reserve `VITE_*` settings for public values. [OAuth configuration template](.env.example)

For Android, initialize the native project once, apply the repository's manifest patch, and run on a device or emulator.

```sh
npm run tauri:android:init
npm run tauri:android:patch-manifest
npm run tauri:android:dev
```

## Tests and Android delivery

The Vitest suite covers XML metadata preservation, Korean RTF round trips and formatting offsets, offline sync conflicts, OAuth state validation, and editor interactions. GitHub Actions runs the tests, builds and signs an ARM64 APK, and attaches it to GitHub Releases on version tags when release signing credentials are configured. [Test suite](src/lib/scrivener/__tests__) · [Android workflow](.github/workflows/build-android-apk.yml)
