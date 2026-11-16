use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_fs::FsExt;
use tauri_plugin_opener::OpenerExt;

const ALLOWED_OAUTH_HOSTS: &[&str] = &["accounts.google.com", "www.dropbox.com"];
const ALLOWED_OAUTH_QUERY_KEYS: &[&str] = &[
    "code",
    "state",
    "scope",
    "error",
    "error_description",
    "authuser",
    "prompt",
    "hd",
    "iss",
];
const MAX_OAUTH_QUERY_LEN: usize = 4096;
const MAX_VAULT_VALUE_LEN: usize = 65_536;

#[derive(Default)]
struct OAuthLoopbackState {
    pending_callback_url: Arc<Mutex<Option<String>>>,
    active_generation: Arc<AtomicU64>,
}

#[derive(Default)]
struct VaultIoLock {
    mutex: Mutex<()>,
}

fn is_allowed_oauth_authorize_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.len() > 4096 || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return false;
    }
    let Some(after_scheme) = trimmed.strip_prefix("https://") else {
        return false;
    };
    let authority_end = after_scheme
        .find(['/', '?', '#'])
        .unwrap_or(after_scheme.len());
    let authority = &after_scheme[..authority_end];
    if authority.is_empty() || authority.contains('@') || authority.contains(':') {
        return false;
    }
    ALLOWED_OAUTH_HOSTS
        .iter()
        .any(|allowed| authority.eq_ignore_ascii_case(allowed))
}

fn percent_decode_bytes(input: &str) -> Vec<u8> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
        } else if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
            out.push(bytes[i]);
            i += 1;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    out
}

fn strict_percent_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 3);
    for &b in bytes {
        let is_unreserved = b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~');
        if is_unreserved {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Validates and canonicalizes an incoming OAuth loopback query string:
/// - Must contain `code` or `error`
/// - Retains only allowlisted OAuth parameters
/// - Strictly RFC 3986 percent-encodes values so HTML/script characters cannot appear raw
fn sanitize_oauth_callback_query(raw_query: &str) -> Option<String> {
    if raw_query.is_empty() || raw_query.len() > MAX_OAUTH_QUERY_LEN {
        return None;
    }

    let mut sanitized_pairs = Vec::new();
    let mut has_code_or_error = false;

    for pair in raw_query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (raw_key, raw_val) = match pair.split_once('=') {
            Some((k, v)) => (k, v),
            None => (pair, ""),
        };
        let key_bytes = percent_decode_bytes(raw_key);
        let Ok(key_str) = std::str::from_utf8(&key_bytes) else {
            continue;
        };
        if !ALLOWED_OAUTH_QUERY_KEYS.contains(&key_str) {
            continue;
        }
        if key_str == "code" || key_str == "error" {
            if raw_val.is_empty() {
                continue;
            }
            has_code_or_error = true;
        }
        let val_bytes = percent_decode_bytes(raw_val);
        let encoded_val = strict_percent_encode(&val_bytes);
        sanitized_pairs.push(format!("{key_str}={encoded_val}"));
    }

    if !has_code_or_error || sanitized_pairs.is_empty() {
        return None;
    }

    Some(sanitized_pairs.join("&"))
}

fn is_allowed_loopback_path(path: &str) -> bool {
    matches!(path, "/" | "/callback" | "/oauth/callback")
}

fn is_valid_vault_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 128
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b':'))
}

fn is_sensitive_system_directory(canon: &Path) -> bool {
    if canon.parent().is_none() {
        return true;
    }

    let blocked_components = [
        ".ssh",
        ".gnupg",
        ".aws",
        ".kube",
        "windows",
        "system32",
        "program files",
        "program files (x86)",
        "programdata",
        "etc",
        "proc",
        "sys",
    ];

    for comp in canon.components() {
        if let Component::Normal(os_str) = comp {
            let lower = os_str.to_string_lossy().to_ascii_lowercase();
            if blocked_components.contains(&lower.as_str()) {
                return true;
            }
        }
    }
    false
}

fn directory_looks_like_scriv_or_empty(dir: &Path) -> Result<bool, String> {
    let name_is_scriv = dir
        .file_name()
        .map(|n| n.to_string_lossy().to_ascii_lowercase().ends_with(".scriv"))
        .unwrap_or(false);
    if name_is_scriv {
        return Ok(true);
    }

    let entries: Vec<_> = fs::read_dir(dir)
        .map_err(|e| format!("선택한 폴더를 읽을 수 없습니다: {e}"))?
        .filter_map(|e| e.ok())
        .collect();

    // Empty folder initialization is supported
    if entries.is_empty() {
        return Ok(true);
    }

    // Direct .scrivx inside folder
    let has_scrivx = entries.iter().any(|entry| {
        entry.file_type().map(|t| t.is_file()).unwrap_or(false)
            && entry
                .file_name()
                .to_string_lossy()
                .to_ascii_lowercase()
                .ends_with(".scrivx")
    });
    if has_scrivx {
        return Ok(true);
    }

    // Single child directory containing .scrivx or ending with .scriv
    let subdirs: Vec<_> = entries
        .iter()
        .filter(|e| e.file_type().map(|t| t.is_dir()).unwrap_or(false))
        .collect();
    if subdirs.len() == 1 {
        let sub_path = subdirs[0].path();
        if sub_path
            .file_name()
            .map(|n| n.to_string_lossy().to_ascii_lowercase().ends_with(".scriv"))
            .unwrap_or(false)
        {
            return Ok(true);
        }
        if let Ok(sub_entries) = fs::read_dir(&sub_path) {
            if sub_entries.filter_map(|e| e.ok()).any(|e| {
                e.file_type().map(|t| t.is_file()).unwrap_or(false)
                    && e.file_name()
                        .to_string_lossy()
                        .to_ascii_lowercase()
                        .ends_with(".scrivx")
            }) {
                return Ok(true);
            }
        }
    }

    Ok(false)
}

fn resolve_vault_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let base_dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("보안 저장소 경로 조회 실패: {e}"))?;
    let security_dir = base_dir.join("security");
    if !security_dir.exists() {
        fs::create_dir_all(&security_dir)
            .map_err(|e| format!("보안 저장소 디렉터리 생성 실패: {e}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&security_dir, fs::Permissions::from_mode(0o700));
        }
    }
    Ok(security_dir.join("vault.json"))
}

fn read_vault_map(vault_path: &Path) -> BTreeMap<String, String> {
    let Ok(raw) = fs::read_to_string(vault_path) else {
        return BTreeMap::new();
    };
    serde_json::from_str::<BTreeMap<String, String>>(&raw).unwrap_or_default()
}

fn write_vault_map(vault_path: &Path, map: &BTreeMap<String, String>) -> Result<(), String> {
    let serialized =
        serde_json::to_string(map).map_err(|e| format!("보안 저장소 직렬화 실패: {e}"))?;
    let tmp_path = vault_path.with_extension("json.tmp");
    fs::write(&tmp_path, serialized.as_bytes())
        .map_err(|e| format!("보안 저장소 기록 실패: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600));
    }
    fs::rename(&tmp_path, vault_path).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("보안 저장소 저장 실패: {e}")
    })
}

#[tauri::command]
fn open_external_auth_url(app: AppHandle, url: String) -> Result<(), String> {
    if !is_allowed_oauth_authorize_url(&url) {
        return Err("허용되지 않은 외부 인증 URL입니다.".to_string());
    }
    app.opener()
        .open_url(&url, None::<&str>)
        .or_else(|_| app.opener().open_url(&url, Some("inAppBrowser")))
        .map_err(|e| format!("시스템 브라우저에서 클라우드 로그인 창을 열지 못했습니다: {e}"))
}

#[tauri::command]
fn authorize_local_scriv_directory(app: AppHandle, path: String) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed.starts_with("saf:///") || trimmed.starts_with("content://") {
        return Ok(trimmed.to_string());
    }

    let candidate = PathBuf::from(trimmed);
    let target_dir = if candidate
        .extension()
        .map(|ext| ext.eq_ignore_ascii_case("scrivx"))
        .unwrap_or(false)
    {
        candidate
            .parent()
            .map(Path::to_path_buf)
            .ok_or_else(|| "유효하지 않은 .scrivx 상위 폴더 경로입니다.".to_string())?
    } else {
        candidate
    };

    let canon = fs::canonicalize(&target_dir)
        .map_err(|_| "선택한 로컬 폴더를 찾을 수 없거나 접근할 수 없습니다.".to_string())?;
    let meta =
        fs::metadata(&canon).map_err(|_| "선택한 로컬 경로 정보를 확인할 수 없습니다.".to_string())?;
    if !meta.is_dir() {
        return Err("선택한 경로가 폴더가 아닙니다.".to_string());
    }
    if is_sensitive_system_directory(&canon) {
        return Err("보안상 시스템 및 민감 폴더는 프로젝트 경로로 열 수 없습니다.".to_string());
    }
    if !directory_looks_like_scriv_or_empty(&canon)? {
        return Err(
            "선택한 폴더 내부에 유효한 프로젝트(.scrivx) 파일이 존재하지 않습니다.".to_string(),
        );
    }

    app.fs_scope()
        .allow_directory(&canon, true)
        .map_err(|e| format!("로컬 프로젝트 폴더 권한 설정에 실패했습니다: {e}"))?;

    Ok(canon.to_string_lossy().to_string())
}

#[tauri::command]
fn vault_read_entry(
    app: AppHandle,
    vault_lock: State<'_, VaultIoLock>,
    key: String,
) -> Result<Option<String>, String> {
    if !is_valid_vault_key(&key) {
        return Err("유효하지 않은 보안 저장소 키입니다.".to_string());
    }
    let _guard = vault_lock
        .mutex
        .lock()
        .map_err(|_| "보안 저장소 잠금 오류".to_string())?;
    let vault_path = resolve_vault_file_path(&app)?;
    let map = read_vault_map(&vault_path);
    Ok(map.get(&key).cloned())
}

#[tauri::command]
fn vault_write_entry(
    app: AppHandle,
    vault_lock: State<'_, VaultIoLock>,
    key: String,
    value: String,
) -> Result<(), String> {
    if !is_valid_vault_key(&key) {
        return Err("유효하지 않은 보안 저장소 키입니다.".to_string());
    }
    if value.len() > MAX_VAULT_VALUE_LEN {
        return Err("보안 저장소 항목 크기가 허용 한도를 초과했습니다.".to_string());
    }
    let _guard = vault_lock
        .mutex
        .lock()
        .map_err(|_| "보안 저장소 잠금 오류".to_string())?;
    let vault_path = resolve_vault_file_path(&app)?;
    let mut map = read_vault_map(&vault_path);
    map.insert(key, value);
    write_vault_map(&vault_path, &map)
}

#[tauri::command]
fn vault_delete_entry(
    app: AppHandle,
    vault_lock: State<'_, VaultIoLock>,
    key: String,
) -> Result<(), String> {
    if !is_valid_vault_key(&key) {
        return Err("유효하지 않은 보안 저장소 키입니다.".to_string());
    }
    let _guard = vault_lock
        .mutex
        .lock()
        .map_err(|_| "보안 저장소 잠금 오류".to_string())?;
    let vault_path = resolve_vault_file_path(&app)?;
    if !vault_path.exists() {
        return Ok(());
    }
    let mut map = read_vault_map(&vault_path);
    if map.remove(&key).is_some() {
        write_vault_map(&vault_path, &map)?;
    }
    Ok(())
}

#[tauri::command]
fn start_oauth_loopback_listener(
    app: AppHandle,
    state: State<'_, OAuthLoopbackState>,
) -> Result<String, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("로컬 OAuth 콜백 서버 포트 바인딩 실패: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("로컬 포트 조회 실패: {e}"))?
        .port();

    listener
        .set_nonblocking(true)
        .map_err(|e| format!("소켓 설정 실패: {e}"))?;

    let my_generation = state.active_generation.fetch_add(1, Ordering::SeqCst) + 1;
    let generation_ref = Arc::clone(&state.active_generation);

    let pending_slot = Arc::clone(&state.pending_callback_url);
    if let Ok(mut guard) = pending_slot.lock() {
        *guard = None;
    }

    let redirect_base = format!("http://127.0.0.1:{port}");
    let app_clone = app.clone();

    std::thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(180);

        while Instant::now() < deadline {
            if generation_ref.load(Ordering::SeqCst) != my_generation {
                break;
            }

            match listener.accept() {
                Ok((mut stream, peer_addr)) => {
                    if !peer_addr.ip().is_loopback() {
                        continue;
                    }

                    let _ = stream.set_nonblocking(false);
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));

                    let mut buffer = [0u8; 8192];
                    let bytes_read = stream.read(&mut buffer).unwrap_or(0);
                    if bytes_read == 0 {
                        continue;
                    }

                    let req_str = String::from_utf8_lossy(&buffer[..bytes_read]);
                    let first_line = req_str.lines().next().unwrap_or("");
                    let mut req_parts = first_line.split_whitespace();
                    let method = req_parts.next().unwrap_or("");
                    let path_and_query = req_parts.next().unwrap_or("/");

                    if method != "GET" {
                        let resp = "HTTP/1.1 405 Method Not Allowed\r\nAllow: GET\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
                        let _ = stream.write_all(resp.as_bytes());
                        let _ = stream.flush();
                        continue;
                    }

                    if path_and_query.starts_with("/favicon") {
                        let resp = "HTTP/1.1 204 No Content\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
                        let _ = stream.write_all(resp.as_bytes());
                        let _ = stream.flush();
                        continue;
                    }

                    let (req_path, raw_query) = match path_and_query.split_once('?') {
                        Some((p, q)) => (p, q),
                        None => (path_and_query, ""),
                    };

                    if !is_allowed_loopback_path(req_path) {
                        let resp = "HTTP/1.1 404 Not Found\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
                        let _ = stream.write_all(resp.as_bytes());
                        let _ = stream.flush();
                        continue;
                    }

                    let Some(sanitized_query) = sanitize_oauth_callback_query(raw_query) else {
                        let resp = "HTTP/1.1 400 Bad Request\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
                        let _ = stream.write_all(resp.as_bytes());
                        let _ = stream.flush();
                        continue;
                    };

                    let is_android_ua = req_str.lines().any(|l| {
                        l.to_ascii_lowercase().starts_with("user-agent:") && l.contains("Android")
                    });

                    let full_callback_url = format!("http://127.0.0.1:{port}/?{sanitized_query}");

                    if let Ok(mut guard) = pending_slot.lock() {
                        *guard = Some(full_callback_url.clone());
                    }
                    let _ = app_clone.emit("oauth-loopback-callback", full_callback_url);

                    let nanos = SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_nanos())
                        .unwrap_or(0);
                    let csp_nonce = format!("bxl{:x}{:x}{:x}", nanos, port, my_generation);

                    // Security: Never interpolate untrusted query params or OAuth codes into HTML/JS or unpinned custom schemes.
                    // Android wakeup uses a static `loopback=1` signal pinned to `package=com.xl1004.xlbinder`;
                    // the WebView retrieves the captured callback directly from Rust memory via `consume_oauth_loopback_result`.
                    let auto_bounce_markup = if is_android_ua {
                        format!(
                            r#"<script nonce="{csp_nonce}">setTimeout(function(){{ window.location.replace("intent://oauth/callback?loopback=1#Intent;scheme=scrivulysses;package=com.xl1004.xlbinder;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end"); }}, 150);</script>
    <a href="intent://oauth/callback?loopback=1#Intent;scheme=scrivulysses;package=com.xl1004.xlbinder;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end" style="display:inline-block;margin-top:18px;padding:12px 22px;border-radius:12px;background:#2563eb;color:#fff;text-decoration:none;font-weight:600;font-size:14px;">BinderXL로 돌아가기</a>"#
                        )
                    } else {
                        format!(
                            r#"<script nonce="{csp_nonce}">setTimeout(function(){{ window.close(); }}, 600);</script>
    <p style="margin-top:14px;font-size:13px;color:#64748b;">이 브라우저 탭을 닫고 BinderXL 창으로 돌아가 주세요.</p>"#
                        )
                    };

                    let html_body = format!(
                        r#"<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>BinderXL 클라우드 계정 연결 완료</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:380px;margin:24px;padding:32px 28px;border-radius:20px;background:#ffffff;box-shadow:0 10px 30px rgba(15,23,42,0.08);text-align:center;">
    <div style="width:48px;height:48px;margin:0 auto 16px;border-radius:50%;background:#dcfce7;color:#16a34a;display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:bold;">✓</div>
    <h1 style="margin:0 0 8px;font-size:18px;font-weight:700;">클라우드 계정 연결이 완료되었습니다</h1>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">이제 BinderXL에서 클라우드 .scriv 프로젝트를 바로 열 수 있습니다.</p>
    {auto_bounce_markup}
  </div>
</body>
</html>"#
                    );

                    let http_response = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-{csp_nonce}'; frame-ancestors 'none'; base-uri 'none'\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{}",
                        html_body.len(),
                        html_body
                    );
                    let _ = stream.write_all(http_response.as_bytes());
                    let _ = stream.flush();
                    break;
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(60));
                }
                Err(_) => break,
            }
        }
    });

    Ok(redirect_base)
}

#[tauri::command]
fn consume_oauth_loopback_result(state: State<'_, OAuthLoopbackState>) -> Option<String> {
    state
        .pending_callback_url
        .lock()
        .ok()
        .and_then(|mut guard| guard.take())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            app.manage(OAuthLoopbackState::default());
            app.manage(VaultIoLock::default());
            Ok(())
        })
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_android_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .invoke_handler(tauri::generate_handler![
            open_external_auth_url,
            authorize_local_scriv_directory,
            vault_read_entry,
            vault_write_entry,
            vault_delete_entry,
            start_oauth_loopback_listener,
            consume_oauth_loopback_result
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_google_and_dropbox_https_auth_urls() {
        assert!(is_allowed_oauth_authorize_url(
            "https://accounts.google.com/o/oauth2/v2/auth?client_id=abc"
        ));
        assert!(is_allowed_oauth_authorize_url(
            "https://www.dropbox.com/oauth2/authorize?client_id=xyz"
        ));
        assert!(!is_allowed_oauth_authorize_url(
            "http://accounts.google.com/o/oauth2/v2/auth"
        ));
        assert!(!is_allowed_oauth_authorize_url(
            "https://accounts.google.com.evil.example/auth"
        ));
        assert!(!is_allowed_oauth_authorize_url(
            "https://accounts.google.com@evil.example/auth"
        ));
        assert!(!is_allowed_oauth_authorize_url("file:///C:/Windows/System32/calc.exe"));
        assert!(!is_allowed_oauth_authorize_url("javascript:alert(1)"));
    }

    #[test]
    fn sanitizes_oauth_query_and_strips_xss_payloads() {
        let raw = "code=auth_code_123&state=scriv_goog_abc%3C%2Fscript%3E%3Cscript%3Ealert(1)&evil=injected";
        let sanitized = sanitize_oauth_callback_query(raw).expect("valid oauth callback");
        assert!(!sanitized.contains("</script>"));
        assert!(!sanitized.contains('<'));
        assert!(!sanitized.contains('>'));
        assert!(!sanitized.contains("evil="));
        assert!(sanitized.contains("code=auth_code_123"));
        assert!(sanitized.contains("%3C%2Fscript%3E"));

        assert!(sanitize_oauth_callback_query("foo=bar").is_none());
        assert!(sanitize_oauth_callback_query("code=").is_none());
    }
}
