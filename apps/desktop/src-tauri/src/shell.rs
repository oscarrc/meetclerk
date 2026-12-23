use crate::Desktop;
use anyhow::{ensure, Result};
use serde_json::json;
use tauri::{
    image::Image,
    menu::MenuBuilder,
    tray::{TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub const DEFAULT: &str = "CommandOrControl+Shift+R";
pub fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}
fn record(app: &AppHandle) {
    show(app);
    if app
        .state::<Desktop>()
        .active
        .try_lock()
        .is_some_and(|s| s.is_none())
    {
        let _ = app.emit("update", "shortcut");
    }
}
pub fn shortcut(app: &AppHandle, key: &str) -> Result<()> {
    let pattern = regex::Regex::new(
        r"^(CommandOrControl\+(Alt\+)?(Shift\+)?|Alt\+(Shift\+)?)([A-Z0-9]|F([1-9]|1[0-2]))$",
    )?;
    ensure!(
        key != "CommandOrControl+K" && pattern.is_match(key),
        "Choose a different shortcut. Ctrl + K is reserved for search."
    );
    let keys = app.global_shortcut();
    if !keys.is_registered(key) {
        keys.on_shortcut(key, |app, _, event| {
            if event.state() == ShortcutState::Pressed && !*app.state::<Desktop>().listening.lock()
            {
                record(app);
            }
        })?;
    }
    Ok(())
}
pub fn change(app: &AppHandle, key: &str) -> Result<()> {
    let state = app.state::<Desktop>();
    let old = state.library.lock().settings()?;
    let previous = old["shortcut"].as_str().unwrap_or(DEFAULT);
    shortcut(app, key)?;
    if let Err(e) = state.library.lock().configure(json!({"shortcut":key})) {
        if previous != key {
            let _ = app.global_shortcut().unregister(key);
        }
        return Err(e);
    }
    if previous != key {
        let _ = app.global_shortcut().unregister(previous);
    }
    Ok(())
}
fn icon(live: bool) -> tauri::Result<Image<'static>> {
    Image::from_bytes(if live {
        include_bytes!("../icons/live.png")
    } else {
        include_bytes!("../icons/tray.png")
    })
}
fn menu(app: &AppHandle, status: Option<&str>) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    MenuBuilder::new(app)
        .text("open", "Open Meetclerk")
        .text(
            "record",
            match status {
                Some("Paused") => "Show paused recording",
                Some(_) => "Show recording controls",
                None => "Start recording",
            },
        )
        .separator()
        .text("quit", "Quit Meetclerk")
        .build()
}
pub fn tray(app: &AppHandle, status: Option<&str>) -> Result<()> {
    if let Some(tray) = app.tray_by_id("recorder") {
        tray.set_icon(Some(icon(status.is_some())?))?;
        tray.set_menu(Some(menu(app, status)?))?;
        tray.set_tooltip(Some(status.unwrap_or("Meetclerk")))?;
    }
    Ok(())
}
pub fn install(app: &AppHandle) -> Result<()> {
    let settings = app.state::<Desktop>().library.lock().settings()?;
    let _ = shortcut(app, settings["shortcut"].as_str().unwrap_or(DEFAULT));
    TrayIconBuilder::with_id("recorder")
        .menu(&menu(app, None)?)
        .tooltip("Meetclerk")
        .icon(icon(false)?)
        .on_tray_icon_event(|tray, event| {
            if matches!(event, TrayIconEvent::Click { .. }) {
                show(tray.app_handle())
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show(app),
            "record" => record(app),
            "quit" => {
                if app
                    .state::<Desktop>()
                    .active
                    .try_lock()
                    .is_some_and(|s| s.is_none())
                {
                    app.exit(0);
                } else {
                    show(app);
                    let handle = app.clone();
                    app.dialog()
                        .message("Stop recording and quit? Meetclerk will keep an unsaved draft.")
                        .buttons(MessageDialogButtons::OkCancelCustom(
                            "Stop and quit".into(),
                            "Keep recording".into(),
                        ))
                        .show(move |yes| {
                            if yes {
                                let _ = handle.emit("update", "quit");
                            }
                        });
                }
            }
            _ => (),
        })
        .build(app)?;
    Ok(())
}
pub fn compact(app: &AppHandle, small: bool) -> Result<()> {
    let win = app.get_webview_window("main").unwrap();
    let state = app.state::<Desktop>();
    let mut old = state.size.lock();
    if small && old.is_none() {
        *old = Some(win.inner_size()?);
        win.set_min_size(Some(LogicalSize::new(470, 130)))?;
        win.set_size(LogicalSize::new(520, 150))?;
        win.set_always_on_top(true)?;
    } else if !small {
        if let Some(previous) = old.take() {
            win.set_min_size(Some(LogicalSize::new(820, 610)))?;
            win.set_size(previous)?;
            win.set_always_on_top(false)?;
        }
    }
    Ok(())
}
