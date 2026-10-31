use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

#[derive(Default)]
struct OAuthLoopbackState {
    pending_callback_url: Arc<Mutex<Option<String>>>,
}

#[tauri::command]
fn open_external_auth_url(app: AppHandle, url: String) -> Result<(), String> {
    app.opener()
        .open_url(&url, None::<&str>)
        .or_else(|_| app.opener().open_url(&url, Some("inAppBrowser")))
        .map_err(|e| format!("시스템 브라우저에서 Google 로그인 창을 열지 못했습니다: {e}"))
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

    let pending_slot = Arc::clone(&state.pending_callback_url);
    if let Ok(mut guard) = pending_slot.lock() {
        *guard = None;
    }

    let redirect_base = format!("http://127.0.0.1:{port}");
    let app_clone = app.clone();

    std::thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(300);

        while Instant::now() < deadline {
            match listener.accept() {
                Ok((mut stream, _addr)) => {
                    let _ = stream.set_nonblocking(false);
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));

                    let mut buffer = [0u8; 8192];
                    let bytes_read = stream.read(&mut buffer).unwrap_or(0);
                    if bytes_read == 0 {
                        continue;
                    }

                    let req_str = String::from_utf8_lossy(&buffer[..bytes_read]);
                    let first_line = req_str.lines().next().unwrap_or("");
                    let path_and_query = first_line
                        .split_whitespace()
                        .nth(1)
                        .unwrap_or("/");

                    // Ignore browser /favicon.ico requests so listener stays alive for actual OAuth redirect
                    if path_and_query.starts_with("/favicon") {
                        let resp = "HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n";
                        let _ = stream.write_all(resp.as_bytes());
                        let _ = stream.flush();
                        continue;
                    }

                    let is_android_ua = req_str
                        .lines()
                        .any(|l| l.to_ascii_lowercase().starts_with("user-agent:") && l.contains("Android"));

                    let full_callback_url = format!("http://127.0.0.1:{port}{path_and_query}");
                    let query_part = path_and_query
                        .find('?')
                        .map(|idx| &path_and_query[idx..])
                        .unwrap_or("");
                    let deep_link_return = format!("scrivulysses://oauth/callback{query_part}");
                    let android_intent_return = format!(
                        "intent://oauth/callback{query_part}#Intent;scheme=scrivulysses;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end"
                    );

                    if let Ok(mut guard) = pending_slot.lock() {
                        *guard = Some(full_callback_url.clone());
                    }
                    let _ = app_clone.emit("oauth-loopback-callback", full_callback_url);

                    let auto_bounce_script = if is_android_ua {
                        format!(
                            r#"<script>setTimeout(function(){{ window.location.replace({:?}); }}, 150);</script>
                            <a href={:?} style="display:inline-block;margin-top:18px;padding:12px 22px;border-radius:12px;background:#2563eb;color:#fff;text-decoration:none;font-weight:600;font-size:14px;">ScrivApp으로 돌아가기</a>"#,
                            deep_link_return, android_intent_return
                        )
                    } else {
                        r#"<script>setTimeout(function(){ window.close(); }, 600);</script>
                        <p style="margin-top:14px;font-size:13px;color:#64748b;">이 브라우저 탭을 닫고 ScrivApp 창으로 돌아가 주세요.</p>"#.to_string()
                    };

                    let html_body = format!(
                        r#"<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ScrivApp Google Drive 연결 완료</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:380px;margin:24px;padding:32px 28px;border-radius:20px;background:#ffffff;box-shadow:0 10px 30px rgba(15,23,42,0.08);text-align:center;">
    <div style="width:48px;height:48px;margin:0 auto 16px;border-radius:50%;background:#dcfce7;color:#16a34a;display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:bold;">✓</div>
    <h1 style="margin:0 0 8px;font-size:18px;font-weight:700;">Google Drive 연결이 완료되었습니다</h1>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">이제 ScrivApp에서 Google Drive의 .scriv 프로젝트를 바로 열 수 있습니다.</p>
    {auto_bounce_script}
  </div>
</body>
</html>"#
                    );

                    let http_response = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{}",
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
            Ok(())
        })
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_android_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .invoke_handler(tauri::generate_handler![
            open_external_auth_url,
            start_oauth_loopback_listener,
            consume_oauth_loopback_result
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
