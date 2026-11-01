import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Patches Tauri v2's generated `AndroidManifest.xml` idempotently with:
 * 1) Storage permissions (`READ_EXTERNAL_STORAGE` / `WRITE_EXTERNAL_STORAGE` / `MANAGE_EXTERNAL_STORAGE` + `requestLegacyExternalStorage`)
 * 2) Android 11+ (API 30–35) `<queries>` package visibility for external `https://` / `http://` browsers (required for OAuth `Intent.ACTION_VIEW` resolution)
 * 3) `android:launchMode="singleTask"` on `.MainActivity` so OAuth callback resumes existing instance
 * 4) Custom Deep Link `<intent-filter>` for `scrivulysses://oauth/callback` (PKCE OAuth 2.0)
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

  // 2. Android 11+ (targetSdk 35) <queries> block so external system browser (Chrome, Samsung Internet, etc.)
  // is visible when opening https://accounts.google.com/o/oauth2/v2/auth via Intent.ACTION_VIEW
  if (!out.includes('<queries>')) {
    const browserQueriesBlock = `    <queries>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <category android:name="android.intent.category.BROWSABLE" />
            <data android:scheme="https" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <category android:name="android.intent.category.BROWSABLE" />
            <data android:scheme="http" />
        </intent>
    </queries>`;

    out = out.replace(
      /<application\b/,
      `${browserQueriesBlock}\n\n    <application`
    );
  }

  // 3. Ensure requestLegacyExternalStorage="true" on <application ...>
  if (!out.includes('android:requestLegacyExternalStorage')) {
    out = out.replace(
      /<application\b/,
      '<application android:requestLegacyExternalStorage="true"'
    );
  }

  // 4. Ensure singleTask launchMode on MainActivity so deep-link OAuth doesn't spawn duplicate task
  out = out.replace(
    /(<activity\b[^>]*android:name="\.MainActivity"[^>]*)(>)/,
    (full, attrs, closeBracket) => {
      if (attrs.includes('android:launchMode=')) {
        return full;
      }
      return `${attrs} android:launchMode="singleTask"${closeBracket}`;
    }
  );

  // 5. Inject scrivulysses://oauth/callback intent-filter inside MainActivity if not present
  if (!out.includes('android:scheme="scrivulysses"')) {
    const deepLinkIntentFilter = `
            <!-- DEEP LINK PLUGIN. AUTO-GENERATED. DO NOT REMOVE. -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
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

/**
 * Patches Tauri v2's generated `MainActivity.kt` idempotently so Android 15 (targetSdk 35)
 * edge-to-edge mode and Samsung Galaxy 3-button / gesture navigation bars never overlap the WebView:
 * - Applies exact `WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()`
 *   top/left/right padding and `max(bars.bottom, ime.bottom)` bottom padding to `android.R.id.content`.
 * - Consumes system bar insets so WebView never double-applies safe-area offsets, while resizing cleanly
 *   when the Android virtual keyboard (`ime`) opens.
 * - Exposes `__SCRIV_ANDROID_UI__.setSystemBarStyle(colorHex, isDarkTheme)` so status/navigation bar
 *   surfaces and icon contrast (`isAppearanceLightStatusBars` / `isAppearanceLightNavigationBars`)
 *   stay synchronized with ScrivApp's active theme & mobile pane.
 */
export function patchMainActivityContent(kotlinSource) {
  const pkgMatch = kotlinSource.match(/^\s*package\s+[^\r\n]+/m);
  const packageDecl = pkgMatch
    ? pkgMatch[0].trim()
    : 'package com.scrivener.ulysses.editor';

  return `${packageDecl}

import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.annotation.Keep
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.max

class MainActivity : TauriActivity() {
  private fun applySystemBarStyle(colorHex: String, isDarkTheme: Boolean) {
    val parsedColor = try {
      Color.parseColor(colorHex)
    } catch (_: IllegalArgumentException) {
      Color.parseColor(if (isDarkTheme) "#1B1C1F" else "#FBFBF9")
    }
    window.decorView.setBackgroundColor(parsedColor)
    findViewById<View>(android.R.id.content)?.setBackgroundColor(parsedColor)
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = !isDarkTheme
      isAppearanceLightNavigationBars = !isDarkTheme
    }
  }

  @Keep
  inner class SystemBarBridge {
    @Keep
    @JavascriptInterface
    fun setSystemBarStyle(colorHex: String, isDarkTheme: Boolean) {
      runOnUiThread {
        try {
          applySystemBarStyle(colorHex, isDarkTheme)
        } catch (_: Throwable) {
          // Ignore lifecycle race during teardown
        }
      }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    val isNightMode =
      (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
        Configuration.UI_MODE_NIGHT_YES
    applySystemBarStyle(if (isNightMode) "#1B1C1F" else "#FBFBF9", isNightMode)

    val rootView: View = findViewById(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(rootView) { view, windowInsets ->
      val bars = windowInsets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(
        bars.left,
        bars.top,
        bars.right,
        max(bars.bottom, ime.bottom)
      )
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(rootView)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(SystemBarBridge(), "__SCRIV_ANDROID_UI__")
  }
}
`;
}

/**
 * Ensures R8 release minification preserves `@JavascriptInterface` bridge methods.
 */
export function patchProguardRulesContent(rulesSource) {
  const marker = '# SCRIVAPP_JS_BRIDGE_KEEP';
  if (rulesSource.includes(marker)) {
    return rulesSource;
  }
  const trimmed = rulesSource.trimEnd();
  const prefix = trimmed.length > 0 ? `${trimmed}\n\n` : '';
  return `${prefix}${marker}
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
`;
}

/**
 * Recursively locates `MainActivity.kt` under `src-tauri/gen/android/app/src/main`.
 */
export function findMainActivityKt(dirPath) {
  if (!fs.existsSync(dirPath)) return null;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isFile() && entry.name === 'MainActivity.kt') {
      return fullPath;
    }
    if (entry.isDirectory()) {
      const nested = findMainActivityKt(fullPath);
      if (nested) return nested;
    }
  }
  return null;
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const androidAppDir = path.resolve(
    process.cwd(),
    'src-tauri/gen/android/app'
  );
  const manifestPath = path.join(androidAppDir, 'src/main/AndroidManifest.xml');

  if (!fs.existsSync(manifestPath)) {
    console.error(
      `[patch-android-manifest] AndroidManifest.xml 파일이 아직 없습니다: ${manifestPath}\n먼저 'npx tauri android init'을 실행해 주세요.`
    );
    process.exit(1);
  }

  const beforeManifest = fs.readFileSync(manifestPath, 'utf-8');
  const afterManifest = patchAndroidManifestContent(beforeManifest);
  fs.writeFileSync(manifestPath, afterManifest, 'utf-8');

  const mainActivityPath = findMainActivityKt(
    path.join(androidAppDir, 'src/main')
  );
  if (!mainActivityPath) {
    console.error(
      `[patch-android-manifest] MainActivity.kt 파일을 찾지 못했습니다: ${path.join(androidAppDir, 'src/main')}`
    );
    process.exit(1);
  }
  const beforeActivity = fs.readFileSync(mainActivityPath, 'utf-8');
  const afterActivity = patchMainActivityContent(beforeActivity);
  fs.writeFileSync(mainActivityPath, afterActivity, 'utf-8');

  const proguardPath = path.join(androidAppDir, 'proguard-rules.pro');
  const beforeProguard = fs.existsSync(proguardPath)
    ? fs.readFileSync(proguardPath, 'utf-8')
    : '';
  const afterProguard = patchProguardRulesContent(beforeProguard);
  fs.writeFileSync(proguardPath, afterProguard, 'utf-8');

  console.log(
    `[patch-android-manifest] AndroidManifest.xml, MainActivity.kt (${path.relative(process.cwd(), mainActivityPath)}), proguard-rules.pro 시스템 바/인셋 패치 완료!`
  );
}
