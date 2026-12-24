use crate::models::Models;
use anyhow::{ensure, Context, Result};
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Arc,
    thread,
    time::Duration,
};

#[derive(Default)]
pub struct Prefix {
    pub frames: u64,
    pub language: Option<String>,
    pub segments: Vec<Value>,
}

#[derive(Default)]
struct State {
    stopped: bool,
    worker: Option<Child>,
    prefix: Prefix,
}

pub struct Live {
    pub id: String,
    settings: Value,
    state: Arc<Mutex<State>>,
}

impl Live {
    pub fn start(
        id: &str,
        worker: PathBuf,
        wav: PathBuf,
        models: Arc<Models>,
        settings: Value,
        emit: impl Fn(Value) + Send + 'static,
    ) -> Self {
        let session = Self {
            id: id.into(),
            settings: settings.clone(),
            state: Arc::default(),
        };
        let state = session.state.clone();
        let id = id.to_owned();
        thread::spawn(move || {
            let send = |live: Value| emit(json!({"meetingId":id, "live":live}));
            let result = stream(&state, &worker, &wav, &models, &settings, send);
            let worker = state.lock().worker.take();
            if let Some(mut child) = worker {
                let _ = child.kill();
                let _ = child.wait();
            }
            if result.is_err() && !state.lock().stopped {
                send(json!({"deferred":true}));
            }
        });
        session
    }

    pub fn stop(&self) {
        let mut state = self.state.lock();
        state.stopped = true;
        if let Some(child) = &mut state.worker {
            let _ = child.kill();
        }
    }

    pub fn prefix(&self, settings: &Value) -> Prefix {
        let mut s = self.state.lock();
        if s.stopped
            && self.settings["transcriber"] == settings["transcriber"]
            && self.settings["language"] == settings["language"]
        {
            std::mem::take(&mut s.prefix)
        } else {
            Prefix::default()
        }
    }
}

impl Drop for Live {
    fn drop(&mut self) {
        self.stop();
    }
}

fn stream(
    state: &Mutex<State>,
    worker: &Path,
    wav: &Path,
    models: &Models,
    settings: &Value,
    send: impl Fn(Value),
) -> Result<()> {
    let _guard = models.processing.try_lock().context("Inference busy")?;
    let model = models.file(settings, "transcriber")?;
    if state.lock().stopped {
        return Ok(());
    }
    let mut child = Command::new(worker)
        .arg(model)
        .arg(wav)
        .arg(settings["language"].as_str().unwrap_or("auto"))
        .arg("--live")
        .args(models.speech_detector())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap()).lines();
    state.lock().worker = Some(child);
    let mut last = 0;
    while !state.lock().stopped {
        // Poll file size independently of capture. Pauses don't enqueue silence or requests.
        let bytes = wav.metadata()?.len().saturating_sub(44);
        if bytes < last + 3 * 16000 * 4 {
            thread::sleep(Duration::from_millis(200));
            continue;
        }
        last = bytes;
        writeln!(input)?;
        let line = output.next().context("Live transcription stopped")??;
        let mut response: Value = serde_json::from_str(&line)?;
        let through = response["through"].as_u64().context("Missing offset")?;
        let mut segments = std::mem::take(
            response["segments"]
                .as_array_mut()
                .context("Missing segments")?,
        );
        let mut s = state.lock();
        if s.stopped {
            break;
        }
        ensure!(through >= s.prefix.frames, "Invalid offset");
        let committed = through > s.prefix.frames;
        if committed {
            s.prefix.frames = through;
            s.prefix.language = response["language"].as_str().map(str::to_owned);
            s.prefix.segments.extend(segments.iter().cloned());
        }
        drop(s);
        for segment in &mut segments {
            if let Some(obj) = segment.as_object_mut() {
                obj.remove("words");
            }
        }
        send(json!({"segments":segments,"committed":committed}));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn only_a_finished_matching_recording_can_resume_once() {
        let settings = json!({"language":"auto","transcriber":"tiny"});
        let session = Live {
            id: "a".into(),
            settings: settings.clone(),
            state: Arc::default(),
        };
        session.state.lock().prefix = Prefix {
            frames: 16000,
            language: Some("en".into()),
            segments: vec![json!({"text":"First"})],
        };
        assert_eq!(session.prefix(&settings).frames, 0);
        session.stop();
        assert_eq!(
            session
                .prefix(&json!({"language":"es","transcriber":"tiny"}))
                .frames,
            0
        );
        assert_eq!(
            session
                .prefix(&json!({"language":"auto","transcriber":"base"}))
                .frames,
            0
        );
        let prefix = session.prefix(&settings);
        assert_eq!(prefix.frames, 16000);
        assert_eq!(prefix.language.as_deref(), Some("en"));
        assert_eq!(prefix.segments[0]["text"], "First");
        assert_eq!(session.prefix(&settings).frames, 0);
    }

    #[test]
    fn missing_whisper_model_defers_without_modifying_the_draft() {
        let temp = tempfile::tempdir().unwrap();
        let models = Arc::new(Models::new(temp.path()).unwrap());
        let wav = temp.path().join("draft.wav");
        std::fs::write(&wav, b"untouched").unwrap();
        let (tx, rx) = mpsc::channel();
        let _session = Live::start(
            "b",
            temp.path().join("worker"),
            wav.clone(),
            models,
            json!({"transcriber":"tiny"}),
            move |v| tx.send(v).unwrap(),
        );
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(3)).unwrap(),
            json!({"meetingId":"b","live":{"deferred":true}})
        );
        assert_eq!(std::fs::read(wav).unwrap(), b"untouched");
    }
}
