#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
mod actions;
mod export;
mod inference;
mod models;
mod playback;
mod search;
mod shell;
mod summary;

use anyhow::{Context, Result};
use meetclerk_audio::Recorder;
use meetclerk_calendar::Calendar;
use meetclerk_core::Library;
use parking_lot::Mutex;
use serde_json::Value;
use std::{env, path::PathBuf, thread, time::Duration};
use tauri::{AppHandle, Manager, PhysicalSize, WindowEvent};

struct Desktop {
    dir: PathBuf,
    resources: PathBuf,
    library: Mutex<Library>,
    calendar: Calendar,
    models: models::Models,
    memory: u64,
    search: Mutex<search::Search>,
    active: Mutex<Option<String>>,
    recorder: Mutex<Option<Recorder>>,
    playback: Mutex<playback::Playback>,
    size: Mutex<Option<PhysicalSize<u32>>>,
    listening: Mutex<bool>,
    clipboard: Mutex<Option<arboard::Clipboard>>,
}

#[tauri::command]
async fn meet(app: AppHandle, action: String, args: Value) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        actions::dispatch(&app, &action, args).map_err(|e| format!("{e:#}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn main() -> Result<()> {
    let mut args = env::args_os().skip(1);
    if args.next().is_some_and(|s| s == "--summarize") {
        return inference::summarize_worker(&PathBuf::from(args.next().context("Missing model")?));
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
        .invoke_handler(tauri::generate_handler![meet])
        .setup(move |app| {
            let library = Library::open(&dir)?;
            library.restore()?;
            let mut system = sysinfo::System::new();
            system.refresh_memory();
            let memory = (system.total_memory() + (1 << 29)) >> 30;
            app.manage(Desktop {
                resources: app.path().resource_dir()?,
                calendar: Calendar::open(&dir)?,
                models: models::Models::new(&dir)?,
                dir,
                library: Mutex::new(library),
                memory,
                search: Mutex::default(),
                active: Mutex::default(),
                recorder: Mutex::default(),
                playback: Mutex::default(),
                size: Mutex::default(),
                listening: Mutex::default(),
                clipboard: Mutex::default(),
            });
            shell::install(app.handle())?;
            let handle = app.handle().clone();
            thread::spawn(move || loop {
                let d = handle.state::<Desktop>();
                if d.calendar.refresh().is_ok() {
                    actions::update(&handle);
                }
                thread::sleep(Duration::from_secs(900));
            });
            let handle = app.handle().clone();
            thread::spawn(move || {
                let d = handle.state::<Desktop>();
                let settings = d.library.lock().settings();
                if let Ok(settings) = settings {
                    let model = settings["embedder"].as_str().unwrap_or("multilingual");
                    let _ = d.search.lock().related(&d.dir, &d.resources, model, "");
                };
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
                if app
                    .state::<Desktop>()
                    .active
                    .try_lock()
                    .is_none_or(|s| s.is_some())
                {
                    api.prevent_exit();
                    shell::show(app);
                }
            }
        });
    Ok(())
}
