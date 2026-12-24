use crate::{export, inference, shell, summary, Desktop};
use anyhow::{bail, ensure, Context, Result};
use serde_json::{json, Value};
use std::{fs, path::PathBuf, thread};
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
    let lib = d.library.lock();
    let mut meetings = lib.list("")?;
    for meeting in meetings.as_array_mut().unwrap() {
        meeting["excerpt"] = json!(summary::excerpt(meeting));
    }
    let mut settings = lib.settings()?;
    let key = settings["shortcut"]
        .as_str()
        .unwrap_or(shell::DEFAULT)
        .to_owned();
    settings["defaultShortcut"] = json!(shell::DEFAULT);
    settings["shortcutAvailable"] = json!(app.global_shortcut().is_registered(key.as_str()));
    settings["shortcut"] = json!(key);
    Ok(json!({
        "meetings": meetings,
        "settings": settings,
        "recordedEvents": lib.recorded_events()?,
        "models": d.models.list(),
        "memory": d.memory,
        "free": fs2::available_space(&d.dir)? / 1_000_000_000,
        "calendar": d.calendar.list()?,
        "clients": lib.clients()?,
        "activity": lib.activity()?
    }))
}
fn process(app: &AppHandle, id: &str) -> Result<()> {
    let state = app.state::<Desktop>();
    let lib = state.library.lock();
    let m = lib.get(id)?;
    ensure!(
        m["audio"] == true && m["status"] != "Recording" && m["status"] != "Processing",
        "Recording unavailable"
    );
    let file = lib.file(id)?;
    let settings = lib.settings()?;
    lib.update(id, json!({"status":"Processing","error":""}))?;
    drop(lib);
    update(app);
    let app = app.clone();
    let id = id.to_owned();
    thread::spawn(move || {
        let state = app.state::<Desktop>();
        let worker = state.resources.join("workers").join(format!(
            "meetclerk-transcribe{}",
            std::env::consts::EXE_SUFFIX
        ));
        let pending = m["pending"] == true;
        let result =
            inference::process(&state.models, &worker, &file, &settings).and_then(|mut result| {
                let lib = state.library.lock();
                if pending {
                    lib.keep_text(&id, result)
                } else {
                    result["status"] = json!("Ready");
                    lib.update(&id, result).map(|_| ())
                }
            });
        if let Err(e) = result {
            let _ = state.library.lock().update(
                &id,
                json!({"status":if pending{"Unsaved"}else{"Audio saved"},"error":e.to_string()}),
            );
        }
        update(&app);
    });
    Ok(())
}
fn search(d: &Desktop, q: &str) -> Result<Value> {
    if !q.chars().any(char::is_alphanumeric) {
        return Ok(json!([]));
    }
    let (meetings, settings) = {
        let lib = d.library.lock();
        (lib.list(q)?, lib.settings()?)
    };
    let mut hits = vec![];
    let lower = q.to_lowercase();
    for m in meetings
        .as_array()
        .unwrap()
        .iter()
        .filter(|m| m["status"] != "Recording")
    {
        let start = m["segments"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|s| {
                s["text"]
                    .as_str()
                    .unwrap_or("")
                    .to_lowercase()
                    .contains(&lower)
            })
            .map(|s| &s["start"]);
        hits.push(json!({"id":m["id"],"start":start}));
    }
    if q.chars().count() >= 3 {
        // Keyword hits should stay available during a long background reindex.
        let Some(mut search) = d.search.try_lock_for(std::time::Duration::from_millis(300)) else {
            return Ok(json!(hits));
        };
        if let Ok(related) = search.related(
            &d.dir,
            &d.resources,
            settings["embedder"].as_str().unwrap_or("multilingual"),
            q,
        ) {
            for row in related {
                if !hits.iter().any(|h| h["id"] == row["id"]) {
                    hits.push(row);
                }
            }
        }
    }
    Ok(json!(hits))
}
pub fn dispatch(app: &AppHandle, action: &str, args: Value) -> Result<Value> {
    let d = app.state::<Desktop>();
    let id = args[0].as_str().unwrap_or("");
    let second = args[1].as_str().unwrap_or("");
    match action {
        "state" => return snapshot(app, &d),
        "configure" => d.library.lock().configure(args[0].clone())?,
        "changeShortcut" => shell::change(app, id)?,
        "captureShortcut" => *d.listening.lock() = args[0] == true,
        "begin" => {
            let mut active = d.active.lock();
            ensure!(active.is_none(), "Already recording");
            let m = d.library.lock().begin(args[0].clone())?;
            *active = Some(m["id"].as_str().unwrap().to_owned());
            drop(active);
            let _ = shell::tray(app, Some("Recording"));
            return Ok(m);
        }
        "startCapture" => {
            let active = d.active.lock();
            let key = active.as_ref().context("Start a meeting first")?;
            let mut recorder = d.recorder.lock();
            ensure!(recorder.is_none(), "Already recording");
            let path = d.library.lock().draft(key)?;
            let handle = app.clone();
            match meetclerk_audio::Recorder::start(&path, move |payload| {
                let _ = handle.emit("capture", payload);
            }) {
                Ok(stream) => *recorder = Some(stream),
                Err(e) => {
                    if !path.exists() {
                        d.library.lock().discard(key)?;
                    }
                    return Err(e);
                }
            }
        }
        "pauseCapture" => d
            .recorder
            .lock()
            .as_ref()
            .context("No active recorder")?
            .pause(args[0] == true),
        "stopCapture" => {
            if let Some(stream) = d.recorder.lock().take() {
                return Ok(json!(stream.stop()?));
            }
        }
        "finish" => {
            let mut active = d.active.lock();
            let Some(key) = active.take() else {
                return Ok(Value::Null);
            };
            if let Some(stream) = d.recorder.lock().take() {
                let _ = stream.stop();
            }
            drop(active);
            let _ = shell::tray(app, None);
            let _ = shell::compact(app, false);
            let lib = d.library.lock();
            if lib.get(&key).is_ok() {
                return lib.finish(&key, false);
            }
        }
        "tray" => shell::tray(app, Some(id))?,
        "compact" => shell::compact(app, args[0] == true)?,
        "quit" => {
            if d.active.lock().is_none() {
                app.exit(0)
            }
        }
        "resolveDraft" => {
            d.playback.lock().stop(id);
            let lib = d.library.lock();
            let m = lib.get(id)?;
            ensure!(
                m["pending"] == true && m["status"] != "Processing" && m["status"] != "Recording",
                "Recording unavailable"
            );
            match second {
                "discard" => lib.discard(id)?,
                "audio" => {
                    lib.keep_audio(id)?;
                    drop(lib);
                    if m["test"] != true {
                        process(app, id)?;
                    }
                }
                "text" => {
                    drop(lib);
                    process(app, id)?;
                }
                _ => bail!("Unknown draft option"),
            }
        }
        "retry" => process(app, id)?,
        "edit" => {
            let mut patch = json!({});
            for field in ["title", "summary", "notes"] {
                if let Some(s) = args[1][field].as_str() {
                    if field != "title" {
                        patch[field] = json!(s)
                    } else if !s.trim().is_empty() {
                        patch[field] = json!(s.trim())
                    }
                }
            }
            if let Some(v) = args[1]["private"].as_bool() {
                patch["private"] = json!(v);
            }
            d.library.lock().update(id, patch)?;
            return Ok(json!(true));
        }
        "deleteMeeting" => {
            d.playback.lock().stop(id);
            d.library.lock().delete_meeting(id)?;
            return Ok(json!(true));
        }
        "removeAudio" => {
            d.playback.lock().stop(id);
            let lib = d.library.lock();
            let m = lib.get(id)?;
            ensure!(
                m["pending"] != true && m["status"] != "Processing" && m["status"] != "Recording",
                "Audio is in use"
            );
            let path = lib.audio(id)?;
            if path.exists() {
                fs::remove_file(path)?;
            }
            lib.update(id, json!({"audio":false,"status":"Notes only"}))?;
        }
        "playback" if second == "stop" => d.playback.lock().stop(id),
        "play" | "playback" => {
            let lib = d.library.lock();
            let m = lib.get(id)?;
            ensure!(
                m["audio"] == true && m["status"] != "Recording",
                "Audio unavailable"
            );
            let path = lib.file(id)?;
            drop(lib);
            if action == "playback" {
                return d
                    .playback
                    .lock()
                    .command(id, &path, second, args[2].as_f64());
            }
            return Ok(json!({"samples":export::waveform(&path)?}));
        }
        "export" => {
            let (m, path) = {
                let lib = d.library.lock();
                (lib.get(id)?, lib.audio(id)?)
            };
            export::export(app, &m, &path, second)?;
        }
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
        "search" => return search(&d, id),
        "addSource" => {
            if id == "file" {
                if let Some(p) = pick(app, &["ics"]) {
                    d.calendar.add(id, &p.to_string_lossy())?;
                }
            } else {
                d.calendar.add(id, second)?;
            }
        }
        "removeSource" => d.calendar.remove(id)?,
        "refresh" => d.calendar.refresh()?,
        "download" => d.models.install(id, None, || update(app))?,
        "importModel" => {
            if let Some(path) = pick(app, &["bin", "gguf"]) {
                d.models.install(id, Some(path), || update(app))?;
            }
        }
        "removeModel" => d.models.remove(id)?,
        "grant" => {
            let mut clip = arboard::Clipboard::new()?;
            let command = std::env::var_os("APPIMAGE")
                .map(PathBuf::from)
                .unwrap_or(std::env::current_exe()?);
            let token = d.library.lock().grant(id, args[1] == true)?;
            let config = json!({
                "mcpServers": {
                    "meetclerk": {
                        "command": command,
                        "args": ["--mcp",format!("--user-data-dir={}", d.dir.display())],
                        "env": {"MEETCLERK_TOKEN": token}
                    }
                }
            });
            clip.set_text(serde_json::to_string_pretty(&config)?)?;
            *d.clipboard.lock() = Some(clip);
        }
        "revoke" => d.library.lock().revoke(id)?,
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
