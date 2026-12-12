// Katana Desk in the tray: with its window closed it keeps running, so Katana on the phone can still reach the
// library (Settings › Sync on this Wi-Fi), and it can start with Windows, hidden in the tray.
//
// - Closing the main window frees it (its page and memory) instead of quitting when "Keep running in the tray"
//   is on: his setting `app.tray`, or, when never set, on while Sync on this Wi-Fi is on.
// - The tray icon: a click opens the window again; its menu has Open and Quit (Quit really quits).
// - "Start with Windows" adds Katana Desk to his sign-in apps with `--hidden`: no window, just the tray.
// - A second start (the desktop shortcut while it sits in the tray) opens the running one's window instead.
use serde::Serialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};
use tauri_plugin_autostart::ManagerExt;

use crate::db;

/// What Windows starts Katana Desk with at sign-in: the tray only, no window.
pub const HIDDEN_ARG: &str = "--hidden";

pub fn started_hidden() -> bool {
    std::env::args().any(|a| a == HIDDEN_ARG)
}

fn setting(app: &AppHandle, key: &str) -> Option<String> {
    db::get_setting(&crate::grimmory::conn_of(app), key).ok().flatten()
}

/// Closing the window leaves Katana Desk running in the tray.
pub fn keeps_running(app: &AppHandle) -> bool {
    match setting(app, "app.tray").as_deref() {
        Some("1") => true,
        Some("0") => false,
        _ => setting(app, "peer.enabled").as_deref() == Some("1"),
    }
}

/// The tray icon, for as long as Katana Desk runs.
pub fn start(app: &AppHandle) -> tauri::Result<()> {
    // test runs (KATANA_QUIET) stay off his screen: no second tray icon
    if std::env::var("KATANA_QUIET").is_ok() {
        return Ok(());
    }
    let open =MenuItem::with_id(app, "open", "Open Katana Desk", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Katana Desk", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &PredefinedMenuItem::separator(app)?, &quit])?;
    let mut tray = TrayIconBuilder::with_id("katana")
        .tooltip("Katana Desk")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "open" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// Brings the main window up, making it again when it was closed to the tray.
pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    // made off the event's own thread: building a window inside a tray or menu event can hang on Windows
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = crate::open_main(&app) {
            eprintln!("the main window couldn't be opened: {e}");
        }
    });
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Background {
    /// closing the window keeps Katana Desk in the tray
    tray: bool,
    /// Katana Desk starts with Windows, in the tray
    autostart: bool,
}

fn background(app: &AppHandle) -> Background {
    Background { tray: keeps_running(app), autostart: app.autolaunch().is_enabled().unwrap_or(false) }
}

/// Settings › Sync on this Wi-Fi: "Keep running in the tray" and "Start with Windows".
#[tauri::command]
pub fn app_background(app: AppHandle) -> Background {
    background(&app)
}

#[tauri::command]
pub fn app_set_tray(app: AppHandle, on: bool) -> Result<Background, String> {
    db::set_setting(&crate::grimmory::conn_of(&app), "app.tray", if on { "1" } else { "0" }).map_err(|e| e.to_string())?;
    // starting with Windows only makes sense when it stays in the tray
    if !on && app.autolaunch().is_enabled().unwrap_or(false) {
        app.autolaunch().disable().map_err(|e| format!("Start with Windows couldn't be turned off: {e}"))?;
    }
    Ok(background(&app))
}

#[tauri::command]
pub fn app_set_autostart(app: AppHandle, on: bool) -> Result<Background, String> {
    if on {
        app.autolaunch().enable().map_err(|e| format!("Start with Windows couldn't be turned on: {e}"))?;
        db::set_setting(&crate::grimmory::conn_of(&app), "app.tray", "1").map_err(|e| e.to_string())?;
    } else {
        app.autolaunch().disable().map_err(|e| format!("Start with Windows couldn't be turned off: {e}"))?;
    }
    Ok(background(&app))
}
