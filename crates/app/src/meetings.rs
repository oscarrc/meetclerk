use crate::{export, inference, live::Live, Application};
use anyhow::{bail, ensure, Context, Result};
use meetclerk_audio::Recorder;
use serde_json::{json, Value};
use std::{fs, path::PathBuf, sync::Arc, thread};

impl Application {
    pub fn idle(&self) -> bool {
        self.active.try_lock().is_some_and(|s| s.is_none())
    }

    pub fn begin(&self, data: Value) -> Result<Value> {
        let mut active = self.active.lock();
        ensure!(active.is_none(), "Already recording");
        let m = self.library.lock().begin(data)?;
        *active = Some(m["id"].as_str().context("Missing meeting ID")?.to_owned());
        Ok(m)
    }

    pub fn start_capture(&self, emit: impl Fn(Value) + Send + Sync + 'static) -> Result<()> {
        let active = self.active.lock();
        let key = active.as_ref().context("Start a meeting first")?;
        let mut recorder = self.recorder.lock();
        ensure!(recorder.is_none(), "Already recording");
        let lib = self.library.lock();
        let path = lib.draft(key)?;
        let settings = lib.settings()?;
        let live = settings["liveTranscription"] != false && lib.get(key)?["test"] != true;
        drop(lib);
        let emit = Arc::new(emit);
        let levels = emit.clone();
        match Recorder::start(&path, move |event| levels(event)) {
            Ok(stream) => *recorder = Some(stream),
            Err(e) => {
                if !path.exists() {
                    self.library.lock().discard(key)?;
                }
                return Err(e);
            }
        }
        if live {
            *self.live.lock() = Some(Live::start(
                key,
                self.worker.clone(),
                path,
                self.models.clone(),
                settings,
                move |v| emit(v),
            ));
        }
        Ok(())
    }

    pub fn pause_capture(&self, paused: bool) -> Result<()> {
        self.recorder
            .lock()
            .as_ref()
            .context("No active recorder")?
            .pause(paused);
        Ok(())
    }

    pub fn stop_capture(&self) -> Result<Option<f64>> {
        let mut recorder = self.recorder.lock();
        if let Some(session) = self.live.lock().as_ref() {
            session.stop();
        }
        recorder.take().map(Recorder::stop).transpose()
    }

    pub fn finish(&self) -> Result<Value> {
        let mut active = self.active.lock();
        let Some(key) = active.take() else {
            return Ok(Value::Null);
        };
        let _ = self.stop_capture();
        let lib = self.library.lock();
        if lib.get(&key).is_ok() {
            lib.finish(&key, false)
        } else {
            Ok(Value::Null)
        }
    }

    fn take_live(&self, id: &str) -> Option<Live> {
        self.live.lock().take_if(|session| session.id == id)
    }

    pub fn resolve_draft(
        self: &Arc<Self>,
        id: &str,
        choice: &str,
        notify: impl Fn() + Send + 'static,
    ) -> Result<()> {
        self.playback.lock().stop(id);
        let lib = self.library.lock();
        let m = lib.get(id)?;
        ensure!(
            m["pending"] == true && m["status"] != "Processing" && m["status"] != "Recording",
            "Recording unavailable"
        );
        match choice {
            "discard" => {
                self.take_live(id);
                return lib.discard(id);
            }
            "audio" => {
                lib.keep_audio(id)?;
                if m["test"] == true {
                    self.take_live(id);
                    return Ok(());
                }
            }
            "text" => (),
            _ => bail!("Unknown draft option"),
        }
        drop(lib);
        self.process(id, notify)
    }

    pub fn process(self: &Arc<Self>, id: &str, notify: impl Fn() + Send + 'static) -> Result<()> {
        let lib = self.library.lock();
        let m = lib.get(id)?;
        ensure!(
            m["audio"] == true && m["status"] != "Recording" && m["status"] != "Processing",
            "Recording unavailable"
        );
        let file = lib.file(id)?;
        let settings = lib.settings()?;
        lib.update(id, json!({"status":"Processing","error":""}))?;
        drop(lib);
        notify();
        let prefix = self
            .take_live(id)
            .map(|s| s.prefix(&settings))
            .unwrap_or_default();
        let state = self.clone();
        let id = id.to_owned();
        thread::spawn(move || {
            let pending = m["pending"] == true;
            let result = inference::process(&state.models, &state.worker, &file, &settings, prefix)
                .and_then(|mut result| {
                    let lib = state.library.lock();
                    if pending {
                        lib.keep_text(&id, result)
                    } else {
                        result["status"] = json!("Ready");
                        lib.update(&id, result).map(|_| ())
                    }
                });
            if let Err(e) = result {
                let status = if pending { "Unsaved" } else { "Audio saved" };
                let _ = state
                    .library
                    .lock()
                    .update(&id, json!({"status": status, "error": e.to_string()}));
            }
            notify();
        });
        Ok(())
    }

    pub fn edit(&self, id: &str, changes: &Value) -> Result<()> {
        let mut patch = json!({});
        for field in ["title", "summary", "notes"] {
            if let Some(s) = changes[field].as_str() {
                if field != "title" {
                    patch[field] = json!(s)
                } else if !s.trim().is_empty() {
                    patch[field] = json!(s.trim())
                }
            }
        }
        if let Some(v) = changes["private"].as_bool() {
            patch["private"] = json!(v);
        }
        let lib = self.library.lock();
        if let Some(rename) = changes.get("renameSpeaker") {
            let speaker = rename["speaker"].as_str().context("Missing speaker")?;
            let name = rename["name"].as_str().context("Missing name")?.trim();
            ensure!(
                name.chars().count() <= 80 && !name.chars().any(char::is_control),
                "Invalid speaker name"
            );
            let mut meeting = lib.get(id)?;
            ensure!(
                meeting["status"] != "Processing",
                "Wait for processing to finish"
            );
            let segments = meeting["segments"]
                .as_array_mut()
                .context("Missing transcript")?;
            ensure!(
                segments.iter().any(|s| s["speaker"] == speaker),
                "Unknown speaker"
            );
            for line in segments.iter_mut().filter(|s| s["speaker"] == speaker) {
                if name.is_empty() || name == speaker {
                    line.as_object_mut().unwrap().remove("speakerName");
                } else {
                    line["speakerName"] = json!(name);
                }
            }
            patch["segments"] = meeting["segments"].take();
        }
        lib.update(id, patch)?;
        Ok(())
    }

    pub fn delete_meeting(&self, id: &str) -> Result<()> {
        self.playback.lock().stop(id);
        self.library.lock().delete_meeting(id)?;
        self.take_live(id);
        Ok(())
    }

    pub fn remove_audio(&self, id: &str) -> Result<()> {
        self.playback.lock().stop(id);
        let lib = self.library.lock();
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
        Ok(())
    }

    pub fn playback(&self, id: &str, command: &str, seconds: Option<f64>) -> Result<Value> {
        if command == "stop" {
            self.playback.lock().stop(id);
            return Ok(Value::Null);
        }
        let path = self.playable(id)?;
        self.playback.lock().command(id, &path, command, seconds)
    }
    fn playable(&self, id: &str) -> Result<PathBuf> {
        let lib = self.library.lock();
        let m = lib.get(id)?;
        ensure!(
            m["audio"] == true && m["status"] != "Recording",
            "Audio unavailable"
        );
        lib.file(id)
    }

    pub fn waveform(&self, id: &str) -> Result<Value> {
        export::waveform(&self.playable(id)?)
    }

    pub fn export(
        &self,
        id: &str,
        format: &str,
        choose: impl FnOnce(String) -> Result<Option<PathBuf>>,
    ) -> Result<()> {
        let (m, path) = {
            let lib = self.library.lock();
            (lib.get(id)?, lib.audio(id)?)
        };
        export::export(&m, &path, format, choose)
    }
}
