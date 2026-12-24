#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
mod actions;
mod shell;
mod updates;

use anyhow::{Context, Result};
use meetclerk_app::Application;
use parking_lot::Mutex;
use serde_json::Value;
use std::{env, path::PathBuf, sync::Arc, thread, time::Duration};
use tauri::{AppHandle, Manager, PhysicalSize, WindowEvent};

struct Desktop {
    app: Arc<Application>,
    size: Mutex<Option<PhysicalSize<u32>>>,
    listening: Mutex<bool>,
    clipboard: Mutex<Option<arboard::Clipboard>>,
    updates: updates::Updates,
}

#[tauri::command]
async fn meet(app: AppHandle, action: String, args: Value) -> Result<Value, String> {
    if matches!(action.as_str(), "checkUpdate" | "downloadUpdate") {
        return updates::request(&app, &action)
            .await
            .map_err(|e| e.to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        actions::dispatch(&app, &action, args).map_err(|e| format!("{e:#}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn main() -> Result<()> {
    let mut args = env::args_os().skip(1);
    if args.next().is_some_and(|s| s == "--summarize") {
        return meetclerk_app::summarize_worker(&PathBuf::from(
            args.next().context("Missing model")?,
        ));
    }
    let dir = env::args()
        .skip(1)
        .find_map(|s| s.strip_prefix("--user-data-dir=").map(PathBuf::from))
        .or_else(|| dirs::config_dir().map(|p| p.join("Meetclerk")))
        .context("No profile directory")?;
    if env::args().any(|a| a == "--mcp") {
        return meetclerk_core::mcp(&dir);
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            shell::show(app)
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![meet])
        .setup(move |app| {
            let service = Application::open(&dir, &app.path().resource_dir()?.join("workers"))?;
            service.index_in_background();
            app.manage(Desktop {
                app: service,
                size: Mutex::default(),
                listening: Mutex::default(),
                clipboard: Mutex::default(),
                updates: updates::Updates::default(),
            });
            shell::install(app.handle())?;
            let handle = app.handle().clone();
            thread::spawn(move || loop {
                let d = handle.state::<Desktop>();
                if d.app.calendar.refresh().is_ok() {
                    actions::update(&handle);
                }
                thread::sleep(Duration::from_secs(900));
            });
            Ok(())
        })
        .on_window_event(|win, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = win.hide();
            }
        })
        .build(tauri::generate_context!())?
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                if !app.state::<Desktop>().app.idle() {
                    api.prevent_exit();
                    shell::show(app);
                }
            }
        });
    Ok(())
}
