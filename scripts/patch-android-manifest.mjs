import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function extractReversedGoogleScheme(rawClientId) {
  const suffix = '.apps.googleusercontent.com';
  const trimmed = String(rawClientId || '').trim();
  if (
    !trimmed.endsWith(suffix) ||
    trimmed === 'binderxl-production-pkce-client.apps.googleusercontent.com'
  ) {
    return '';
  }
  const prefix = trimmed.slice(0, -suffix.length);
  if (!/^[a-z0-9-]+$/i.test(prefix)) {
    return '';
  }
  return `com.googleusercontent.apps.${prefix}`;
}

/**
 * Patches Tauri v2's generated `AndroidManifest.xml` idempotently with security-hardened settings:
 * 1) Scoped storage compatibility (`READ_EXTERNAL_STORAGE` maxSdk 32 / `WRITE_EXTERNAL_STORAGE` maxSdk 29 only;
 *    actively strips over-privileged `MANAGE_EXTERNAL_STORAGE` and `requestLegacyExternalStorage`)
 * 2) Disables ADB/cloud app data extraction (`android:allowBackup="false"`, `android:fullBackupContent="false"`)
 * 3) Android 11+ (API 30–35) `<queries>` package visibility for external `https://` browsers only
 * 4) `android:launchMode="singleTask"` on `.MainActivity` so OAuth callback resumes existing instance
 * 5) Public OAuth 2.0 PKCE Deep Link `<intent-filter>` entries:
 *    - `scrivulysses://oauth/callback` (Dropbox PKCE)
 *    - `com.xl1004.xlbinder:/oauth2redirect` (Google Android OAuth 2.0 Public Client — zero Client Secret)
 *    - Optional `com.googleusercontent.apps.<prefix>:/oauth2redirect` when Android Client ID is provided at build time
 *    - Optional verified Android App Links (`https://`)
 */
export function patchAndroidManifestContent(xml, options = {}) {
  let out = xml;

  // Strip over-privileged storage directives if present from older builds
  out = out.replace(
    /[ \t]*<uses-permission\b[^>]*android:name="android\.permission\.MANAGE_EXTERNAL_STORAGE"[^>]*\/>\r?\n?/g,
    ''
  );
  out = out.replace(
    /\s*android:requestLegacyExternalStorage="(?:true|false)"/g,
    ''
  );

  // 1. Legacy storage permissions (bounded by maxSdkVersion; Android 11+ uses SAF via tauri-plugin-android-fs)
  const storagePerms = [
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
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

  // 2. Android 11+ (targetSdk 35) <queries> block restricted to HTTPS browsers for OAuth 2.0
  if (!out.includes('<queries>')) {
    const browserQueriesBlock = `    <queries>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <category android:name="android.intent.category.BROWSABLE" />
            <data android:scheme="https" />
        </intent>
    </queries>`;

    out = out.replace(
      /<application\b/,
      `${browserQueriesBlock}\n\n    <application`
    );
  } else {
    // Strip plaintext http scheme query if previously injected
    out = out.replace(
      /[ \t]*<intent>\s*<action android:name="android\.intent\.action\.VIEW"\s*\/>\s*<category android:name="android\.intent\.category\.BROWSABLE"\s*\/>\s*<data android:scheme="http"\s*\/>\s*<\/intent>\r?\n?/g,
      ''
    );
  }

  // 3. Enforce android:allowBackup="false" and android:fullBackupContent="false" on <application ...>
  out = out.replace(/(<application\b[^>]*)(>)/, (_full, attrs, closeBracket) => {
    let nextAttrs = attrs;
    if (/android:allowBackup="[^"]*"/.test(nextAttrs)) {
      nextAttrs = nextAttrs.replace(
        /android:allowBackup="[^"]*"/g,
        'android:allowBackup="false"'
      );
    } else {
      nextAttrs = `${nextAttrs} android:allowBackup="false"`;
    }
    if (/android:fullBackupContent="[^"]*"/.test(nextAttrs)) {
      nextAttrs = nextAttrs.replace(
        /android:fullBackupContent="[^"]*"/g,
        'android:fullBackupContent="false"'
      );
    } else {
      nextAttrs = `${nextAttrs} android:fullBackupContent="false"`;
    }
    return `${nextAttrs}${closeBracket}`;
  });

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

  // 5a. Inject scrivulysses://oauth/callback + com.xl1004.xlbinder:/oauth2redirect inside DEEP LINK PLUGIN block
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
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.xl1004.xlbinder" />
                <data android:pathPrefix="/oauth2redirect" />
            </intent-filter>
            <!-- DEEP LINK PLUGIN. AUTO-GENERATED. DO NOT REMOVE. -->`;

    out = out.replace(
      /(<activity\b[^>]*android:name="\.MainActivity"[\s\S]*?)(<\/activity>)/,
      `$1${deepLinkIntentFilter}\n        $2`
    );
  } else if (!out.includes('android:scheme="com.xl1004.xlbinder"')) {
    const packageOAuthFilter = `            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.xl1004.xlbinder" />
                <data android:pathPrefix="/oauth2redirect" />
            </intent-filter>`;
    if (
      out.includes('<!-- DEEP LINK PLUGIN. AUTO-GENERATED. DO NOT REMOVE. -->')
    ) {
      out = out.replace(
        /(\s*<!-- DEEP LINK PLUGIN\. AUTO-GENERATED\. DO NOT REMOVE\. -->)(?![\s\S]*<!-- DEEP LINK PLUGIN\. AUTO-GENERATED\. DO NOT REMOVE\. -->)/,
        `\n${packageOAuthFilter}$1`
      );
    } else {
      out = out.replace(
        /(<activity\b[^>]*android:name="\.MainActivity"[\s\S]*?)(<\/activity>)/,
        `$1\n${packageOAuthFilter}\n        $2`
      );
    }
  }

  // 5b. Inject Google reversed Client ID scheme (`com.googleusercontent.apps.<prefix>:/oauth2redirect`)
  // outside the DEEP LINK PLUGIN markers so `tauri-plugin-deep-link`'s build.rs never overwrites it.
  const rawGoogleClientId =
    options.googleClientId ??
    process.env.VITE_GOOGLE_ANDROID_CLIENT_ID ??
    process.env.VITE_GOOGLE_CLIENT_ID ??
    '';
  const reversedGoogleScheme = extractReversedGoogleScheme(rawGoogleClientId);
  if (
    reversedGoogleScheme &&
    !out.includes(`android:scheme="${reversedGoogleScheme}"`)
  ) {
    const reversedFilter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="${reversedGoogleScheme}" />
                <data android:pathPrefix="/oauth2redirect" />
            </intent-filter>`;
    out = out.replace(
      /(<activity\b[^>]*android:name="\.MainActivity"[\s\S]*?)(<\/activity>)/,
      `$1${reversedFilter}\n        $2`
    );
  }

  // 6. Optional verified Android App Links (`android:autoVerify="true"`) when BINDERXL_ANDROID_APPLINK_HOST is configured
  const rawAppLinkHost = (
    options.appLinkHost ??
    process.env.BINDERXL_ANDROID_APPLINK_HOST ??
    ''
  ).trim();
  const safeAppLinkHost = /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(rawAppLinkHost)
    ? rawAppLinkHost.toLowerCase()
    : '';
  if (safeAppLinkHost && !out.includes(`android:host="${safeAppLinkHost}"`)) {
    const appLinkFilter = `
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" />
                <data android:host="${safeAppLinkHost}" />
                <data android:pathPrefix="/oauth/callback" />
            </intent-filter>`;
    out = out.replace(
      /(<activity\b[^>]*android:name="\.MainActivity"[\s\S]*?)(<\/activity>)/,
      `$1${appLinkFilter}\n        $2`
    );
  }

  return out;
}

/**
 * Patches Tauri v2's generated `MainActivity.kt` idempotently so:
 * 1) Android 15 (targetSdk 35) edge-to-edge mode and Samsung Galaxy 3-button / gesture navigation bars never overlap the WebView.
 * 2) Incoming OAuth 2.0 PKCE custom URI scheme intents (`com.xl1004.xlbinder:/oauth2redirect`,
 *    `com.googleusercontent.apps.*:/oauth2redirect`, `scrivulysses://oauth/callback`) are captured in both
 *    `onCreate` and `onNewIntent` and delivered directly via `__SCRIV_ANDROID_UI__.consumePendingOAuthRedirect()`.
 */
export function patchMainActivityContent(kotlinSource) {
  const pkgMatch = kotlinSource.match(/^\s*package\s+[^\r\n]+/m);
  const packageDecl = pkgMatch
    ? pkgMatch[0].trim()
    : 'package com.xl1004.xlbinder';

  return `${packageDecl}

import android.content.Intent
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
  @Volatile
  private var pendingOAuthRedirectUrl: String? = null
  private var activeWebView: WebView? = null

  @Synchronized
  private fun storePendingOAuthRedirect(rawUrl: String) {
    pendingOAuthRedirectUrl = rawUrl
  }

  @Synchronized
  private fun takePendingOAuthRedirect(): String? {
    val current = pendingOAuthRedirectUrl
    pendingOAuthRedirectUrl = null
    return current
  }

  private fun captureOAuthRedirectIntent(intent: Intent?) {
    if (intent?.action != Intent.ACTION_VIEW) return
    val rawUrl = intent.dataString ?: return
    if (
      rawUrl.startsWith("com.xl1004.xlbinder:") ||
      rawUrl.startsWith("com.googleusercontent.apps.") ||
      rawUrl.startsWith("scrivulysses://")
    ) {
      storePendingOAuthRedirect(rawUrl)
      activeWebView?.post {
        try {
          activeWebView?.evaluateJavascript(
            "window.dispatchEvent(new Event('binderxl-android-oauth-callback'))",
            null
          )
        } catch (_: Throwable) {
          // Ignore if WebView is not ready yet; JS will consume on mount/focus
        }
      }
    }
  }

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

    @Keep
    @JavascriptInterface
    fun consumePendingOAuthRedirect(): String? {
      return takePendingOAuthRedirect()
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    captureOAuthRedirectIntent(intent)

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

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    captureOAuthRedirectIntent(intent)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    activeWebView = webView
    webView.addJavascriptInterface(SystemBarBridge(), "__SCRIV_ANDROID_UI__")
  }
}
`;
}

/**
 * Ensures R8 release minification preserves `@JavascriptInterface` bridge methods.
 */
export function patchProguardRulesContent(rulesSource) {
  const marker = '# BINDERXL_JS_BRIDGE_KEEP';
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
    `[patch-android-manifest] AndroidManifest.xml, MainActivity.kt (${path.relative(process.cwd(), mainActivityPath)}), proguard-rules.pro 보안/인셋/OAuth 스킴 패치 완료!`
  );
}
