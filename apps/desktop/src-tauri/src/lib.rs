use tauri::{Url, WebviewUrl, WebviewWindowBuilder};

/// The hosted Crossy ERP web app (https://crossy-games-erp.vercel.app by default).
/// CROSSY_ERP_URL at build time changes the default; at launch it overrides it (see README).
fn app_url() -> String {
    std::env::var("CROSSY_ERP_URL")
        .ok()
        .filter(|u| !u.is_empty())
        .or_else(|| option_env!("CROSSY_ERP_URL").map(str::to_string))
        .unwrap_or_else(|| "https://crossy-games-erp.vercel.app".to_string())
}

/// Safari's WebKit user agent plus a marker the web app looks for: when it sees
/// "CrossyERPDesktop" it runs Google sign-in in the system browser, because Google
/// refuses OAuth inside embedded web views.
const USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) CrossyERPDesktop/1.0";

/// Opens a URL in the default browser (or mail app for mailto:).
fn open_externally(url: &Url) {
    let _ = std::process::Command::new("open").arg(url.as_str()).spawn();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Native macOS notifications for the web app's notification bell.
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let url = app_url();
            let external: Url = url.parse().map_err(|e| format!("Invalid CROSSY_ERP_URL '{url}': {e}"))?;
            let app_origin = external.origin();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(external))
                .title("Crossy Games ERP")
                .inner_size(1440.0, 900.0)
                .min_inner_size(1024.0, 680.0)
                .center()
                .background_color(tauri::webview::Color(15, 14, 30, 255))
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
        .expect("error while running Crossy ERP");
}
