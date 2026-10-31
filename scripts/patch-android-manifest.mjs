import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Patches Tauri v2's generated `AndroidManifest.xml` idempotently with:
 * 1) Storage permissions (`READ_EXTERNAL_STORAGE` / `WRITE_EXTERNAL_STORAGE` / `MANAGE_EXTERNAL_STORAGE` + `requestLegacyExternalStorage`)
 * 2) `android:launchMode="singleTask"` on `.MainActivity` so OAuth callback resumes existing instance
 * 3) Custom Deep Link `<intent-filter>` for `scrivulysses://oauth/callback` (PKCE OAuth 2.0)
 *    using Tauri's `DEEP LINK PLUGIN` block markers so `tauri-plugin-deep-link`'s `build.rs` does not duplicate it.
 */
export function patchAndroidManifestContent(xml) {
  let out = xml;

  // 1. Storage permissions before <application
  const storagePerms = [
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
    '<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />',
  ];

  for (const permTag of storagePerms) {
    const permNameMatch = permTag.match(/android:name="([^"]+)"/);
    const permName = permNameMatch ? permNameMatch[1] : '';
    if (permName && !out.includes(permName)) {
      out = out.replace(
        /<application\b/,
        `    ${permTag}\n\n    <application`
      );
    }
  }

  // 2. Ensure requestLegacyExternalStorage="true" on <application ...>
  if (!out.includes('android:requestLegacyExternalStorage')) {
    out = out.replace(
      /<application\b/,
      '<application android:requestLegacyExternalStorage="true"'
    );
  }

  // 3. Ensure singleTask launchMode on MainActivity so deep-link OAuth doesn't spawn duplicate task
  out = out.replace(
    /(<activity\b[^>]*android:name="\.MainActivity"[^>]*)(>)/,
    (full, attrs, closeBracket) => {
      if (attrs.includes('android:launchMode=')) {
        return full;
      }
      return `${attrs} android:launchMode="singleTask"${closeBracket}`;
    }
  );

  // 4. Inject scrivulysses://oauth/callback intent-filter inside MainActivity if not present
  if (!out.includes('android:scheme="scrivulysses"')) {
    const deepLinkIntentFilter = `
            <!-- DEEP LINK PLUGIN. AUTO-GENERATED. DO NOT REMOVE. -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.action.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="scrivulysses" />
                <data android:host="oauth" />
                <data android:pathPrefix="/callback" />
            </intent-filter>
            <!-- DEEP LINK PLUGIN. AUTO-GENERATED. DO NOT REMOVE. -->`;

    out = out.replace(
      /(<activity\b[^>]*android:name="\.MainActivity"[\s\S]*?)(<\/activity>)/,
      `$1${deepLinkIntentFilter}\n        $2`
    );
  }

  return out;
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const manifestPath = path.resolve(
    process.cwd(),
    'src-tauri/gen/android/app/src/main/AndroidManifest.xml'
  );

  if (!fs.existsSync(manifestPath)) {
    console.error(
      `[patch-android-manifest] AndroidManifest.xml 파일이 아직 없습니다: ${manifestPath}\n먼저 'npx tauri android init'을 실행해 주세요.`
    );
    process.exit(1);
  }

  const before = fs.readFileSync(manifestPath, 'utf-8');
  const after = patchAndroidManifestContent(before);
  fs.writeFileSync(manifestPath, after, 'utf-8');
  console.log(
    '[patch-android-manifest] AndroidManifest.xml 권한 및 scrivulysses:// 딥링크 패치 완료!'
  );
}
