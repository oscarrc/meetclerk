//! Meetclerk workflows shared by desktop shells and headless tests.
mod export;
mod inference;
mod live;
mod meetings;
mod models;
mod playback;
mod search;
mod speakers;
mod summary;

use anyhow::{Context, Result};
pub use inference::summarize_worker;
use meetclerk_audio::Recorder;
use meetclerk_calendar::Calendar;
use meetclerk_core::Library;
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    sync::Arc,
    thread,
};

pub struct Application {
    dir: PathBuf,
    worker: PathBuf,
    library: Mutex<Library>,
    pub calendar: Calendar,
    models: Arc<models::Models>,
    live: Mutex<Option<live::Live>>,
    memory: u64,
    search: Mutex<search::Search>,
    active: Mutex<Option<String>>,
    recorder: Mutex<Option<Recorder>>,
    playback: Mutex<playback::Playback>,
}

impl Application {
    pub fn open(dir: &Path, workers: &Path) -> Result<Arc<Self>> {
        let library = Library::open(dir)?;
        library.restore()?;
        let mut system = sysinfo::System::new();
        system.refresh_memory();
        Ok(Arc::new(Self {
            dir: dir.to_owned(),
            worker: workers.join(format!(
                "meetclerk-transcribe{}",
                std::env::consts::EXE_SUFFIX
            )),
            library: Mutex::new(library),
            calendar: Calendar::open(dir)?,
            models: Arc::new(models::Models::new(dir)?),
            live: Mutex::default(),
            memory: (system.total_memory() + (1 << 29)) >> 30,
            search: Mutex::default(),
            active: Mutex::default(),
            recorder: Mutex::default(),
            playback: Mutex::default(),
        }))
    }

    pub fn snapshot(&self) -> Result<Value> {
        let lib = self.library.lock();
        let mut meetings = lib.list("")?;
        for meeting in meetings.as_array_mut().context("Expected meetings")? {
            meeting["excerpt"] = json!(summary::excerpt(meeting));
        }
        Ok(json!({
            "meetings": meetings,
            "settings": lib.settings()?,
            "recordedEvents": lib.recorded_events()?,
            "models": self.models.list(),
            "memory": self.memory,
            "free": fs2::available_space(&self.dir)? / 1_000_000_000,
            "calendar": self.calendar.list()?,
            "clients": lib.clients()?,
            "activity": lib.activity()?
        }))
    }

    pub fn settings(&self) -> Result<Value> {
        self.library.lock().settings()
    }

    pub fn configure(self: &Arc<Self>, patch: Value) -> Result<()> {
        let changed = patch.get("embedder").is_some();
        self.library.lock().configure(patch)?;
        if changed {
            self.index_in_background();
        }
        Ok(())
    }

    pub fn index_in_background(self: &Arc<Self>) {
        let app = self.clone();
        thread::spawn(move || {
            // Read the current selection after acquiring the lock. A later selection
            // may have superseded the one that originally requested this rebuild.
            let mut search = app.search.lock();
            if let Ok(settings) = app.settings() {
                if let Some(id) = settings["embedder"].as_str() {
                    let _ = search.related(&app.dir, &app.models, id, "");
                }
            }
        });
    }

    pub fn install_model(
        self: &Arc<Self>,
        id: &str,
        source: Option<PathBuf>,
        notify: impl Fn(),
    ) -> Result<()> {
        self.models.install(id, source, notify)?;
        if self.settings()?["embedder"] == id {
            self.index_in_background();
        }
        Ok(())
    }

    pub fn remove_model(&self, id: &str) -> Result<()> {
        if models::lookup(id)?["kind"] == "embedder" {
            // Release the memory map before removing a model on Windows.
            let mut search = self.search.lock();
            *search = search::Search::default();
            self.models.remove(id)
        } else {
            self.models.remove(id)?;
            if models::lookup(id)?["kind"] == "speaker" {
                self.library
                    .lock()
                    .configure(json!({"distinguishSpeakers":false}))?;
            }
            Ok(())
        }
    }

    pub fn grant(&self, name: &str, transcripts: bool, command: &Path) -> Result<Value> {
        let token = self.library.lock().grant(name, transcripts)?;
        Ok(json!({"mcpServers":{"meetclerk":{
            "command": command,
            "args":["--mcp",format!("--user-data-dir={}", self.dir.display())],
            "env":{"MEETCLERK_TOKEN":token}
        }}}))
    }
    pub fn revoke(&self, id: &str) -> Result<()> {
        self.library.lock().revoke(id)
    }
}

#[cfg(test)]
mod tests;
