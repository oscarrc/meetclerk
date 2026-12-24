use crate::{shell, Desktop};
use anyhow::{bail, ensure, Result};
use serde_json::{json, Value};
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_global_shortcut::GlobalShortcutExt;
use tauri_plugin_notification::NotificationExt;

pub fn update(app: &AppHandle) {
    let _ = app.emit("update", ());
}
fn pick(app: &AppHandle, ext: &[&str]) -> Option<PathBuf> {
    app.dialog()
        .file()
        .add_filter("Supported files", ext)
        .blocking_pick_file()?
        .into_path()
        .ok()
}
fn snapshot(app: &AppHandle, d: &Desktop) -> Result<Value> {
    let mut snapshot = d.app.snapshot()?;
    let settings = &mut snapshot["settings"];
    let key = settings["shortcut"]
        .as_str()
        .unwrap_or(shell::DEFAULT)
        .to_owned();
    settings["defaultShortcut"] = json!(shell::DEFAULT);
    settings["shortcutAvailable"] = json!(app.global_shortcut().is_registered(key.as_str()));
    settings["shortcut"] = json!(key);
    Ok(snapshot)
}

fn notifier(app: &AppHandle) -> impl Fn() + Send + 'static {
    let handle = app.clone();
    move || update(&handle)
}

pub fn dispatch(app: &AppHandle, action: &str, args: Value) -> Result<Value> {
    let desktop = app.state::<Desktop>();
    let d = &desktop.app;
    let id = args[0].as_str().unwrap_or("");
    let second = args[1].as_str().unwrap_or("");
    let _guard = match action {
        "begin" | "retry" | "resolveDraft" | "download" | "importModel" => {
            Some(desktop.updates.allow_work()?)
        }
        _ => None,
    };
    match action {
        "state" => return snapshot(app, &desktop),
        "installUpdate" => return desktop.updates.install(app, d),
        "configure" => d.configure(args[0].clone())?,
        "changeShortcut" => shell::change(app, id)?,
        "captureShortcut" => *desktop.listening.lock() = args[0] == true,
        "begin" => {
            let m = d.begin(args[0].clone())?;
            let _ = shell::tray(app, Some("Recording"));
            return Ok(m);
        }
        "startCapture" => {
            let handle = app.clone();
            d.start_capture(move |payload| {
                let _ = handle.emit("capture", payload);
            })?;
        }
        "pauseCapture" => d.pause_capture(args[0] == true)?,
        "stopCapture" => return Ok(json!(d.stop_capture()?)),
        "finish" => {
            let result = d.finish();
            let _ = shell::tray(app, None);
            let _ = shell::compact(app, false);
            return result;
        }
        "tray" => shell::tray(app, Some(id))?,
        "compact" => shell::compact(app, args[0] == true)?,
        "quit" => {
            if d.idle() {
                app.exit(0)
            }
        }
        "resolveDraft" => d.resolve_draft(id, second, notifier(app))?,
        "retry" => d.process(id, notifier(app))?,
        "edit" => {
            d.edit(id, &args[1])?;
            return Ok(json!(true));
        }
        "deleteMeeting" => {
            d.delete_meeting(id)?;
            return Ok(json!(true));
        }
        "removeAudio" => d.remove_audio(id)?,
        "playback" => return d.playback(id, second, args[2].as_f64()),
        "play" => return Ok(json!({"samples": d.waveform(id)?})),
        "export" => d.export(id, second, |name| {
            Ok(app
                .dialog()
                .file()
                .set_file_name(name)
                .blocking_save_file()
                .map(|path| path.into_path())
                .transpose()?)
        })?,
        "openLink" => {
            let url = tauri::Url::parse(id)?;
            ensure!(matches!(url.scheme(), "http" | "https"), "Unsupported link");
            if app
                .dialog()
                .message(format!("Open link in your browser?\n{url}"))
                .buttons(MessageDialogButtons::OkCancel)
                .blocking_show()
            {
                open::that(url.as_str())?;
            }
        }
        "search" => return d.search(id),
        "addSource" => {
            if id == "file" {
                let Some(path) = pick(app, &["ics"]) else {
                    return Ok(json!(false));
                };
                d.calendar.add(id, &path.to_string_lossy())?;
            } else {
                d.calendar.add(id, second)?;
            }
            return Ok(json!(true));
        }
        "removeSource" => d.calendar.remove(id)?,
        "refresh" => d.calendar.refresh()?,
        "download" => d.install_model(id, None, || update(app))?,
        "importModel" => {
            if let Some(path) = pick(app, &["bin", "gguf", "onnx"]) {
                d.install_model(id, Some(path), || update(app))?;
            }
        }
        "removeModel" => d.remove_model(id)?,
        "grant" => {
            let mut clip = arboard::Clipboard::new()?;
            let command = std::env::var_os("APPIMAGE")
                .map(PathBuf::from)
                .unwrap_or(std::env::current_exe()?);
            let config = d.grant(id, args[1] == true, &command)?;
            clip.set_text(serde_json::to_string_pretty(&config)?)?;
            *desktop.clipboard.lock() = Some(clip);
        }
        "revoke" => d.revoke(id)?,
        "notify" => app
            .notification()
            .builder()
            .title("Meetclerk")
            .body(id)
            .show()?,
        _ => bail!("Unknown command"),
    }
    Ok(Value::Null)
}
