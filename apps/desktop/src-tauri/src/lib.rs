use tauri::{Url, WebviewUrl, WebviewWindowBuilder};

/// The hosted Smarty ERP web app (https://smarty-erp-zain.vercel.app by default).
/// CROSSY_ERP_URL at build time changes the default; at launch it overrides it (see README).
fn app_url() -> String {
    std::env::var("CROSSY_ERP_URL")
        .ok()
        .filter(|u| !u.is_empty())
        .or_else(|| option_env!("CROSSY_ERP_URL").map(str::to_string))
        .unwrap_or_else(|| "https://smarty-erp-zain.vercel.app".to_string())
}

/// Safari's WebKit user agent plus a marker the web app looks for: when it sees
/// "CrossyERPDesktop" it runs Google sign-in in the system browser, because Google
/// refuses OAuth inside embedded web views.
#[cfg(target_os = "macos")]
const USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) CrossyERPDesktop/1.0";
/// Windows uses WebView2 (Chromium): same marker, Chromium's user agent.
#[cfg(not(target_os = "macos"))]
const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0 CrossyERPDesktop/1.0";

/// Opens a URL in the default browser (or mail app for mailto:).
fn open_externally(url: &Url) {
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(url.as_str()).spawn();
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // rundll32 opens the URL with the default handler without flashing a console window.
        let _ = std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url.as_str()])
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn();
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let _ = std::process::Command::new("xdg-open").arg(url.as_str()).spawn();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Native notifications (macOS and Windows) for the web app's notification bell.
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let url = app_url();
            let external: Url = url.parse().map_err(|e| format!("Invalid CROSSY_ERP_URL '{url}': {e}"))?;
            let app_origin = external.origin();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(external))
                .title("Smarty ERP")
                .inner_size(1440.0, 900.0)
                .min_inner_size(1024.0, 680.0)
                .center()
                .background_color(tauri::webview::Color(248, 250, 252, 255))
                .user_agent(USER_AGENT)
                .on_navigation(move |target| {
                    match target.scheme() {
                        "http" | "https" => {
                            // Desktop sign-in approval happens in the browser, where Google allows it.
                            if target.origin() == app_origin {
                                if target.path().starts_with("/desktop-auth/") {
                                    open_externally(target);
                                    return false;
                                }
                                return true;
                            }
                            // Any other website opens in the browser instead of replacing the ERP.
                            open_externally(target);
                            false
                        }
                        "mailto" | "tel" => {
                            open_externally(target);
                            false
                        }
                        // about:blank, tauri:// and other internal loads.
                        _ => true,
                    }
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Smarty ERP");
}
