use super::{Library, items, now};
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use std::{
    fs, io,
    path::{Path, PathBuf},
};
use uuid::Uuid;

fn remove_if_present(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        result => Ok(result?),
    }
}

impl Library {
    pub fn draft(&self, id: &str) -> Result<PathBuf> {
        let id = Uuid::parse_str(id)?;
        Ok(self.dir.join(format!("{id}.pending.wav")))
    }

    pub fn audio(&self, id: &str) -> Result<PathBuf> {
        let id = Uuid::parse_str(id)?;
        Ok(self.dir.join(format!("{id}.wav")))
    }

    pub fn file(&self, id: &str) -> Result<PathBuf> {
        let draft = self.draft(id)?;
        if draft.try_exists()? {
            Ok(draft)
        } else {
            self.audio(id)
        }
    }

    pub fn finish(&self, id: &str, interrupted: bool) -> Result<Value> {
        ensure!(self.get(id)?["pending"] == true, "Already saved");
        match meetclerk_audio::recover(&self.draft(id)?) {
            Ok(0.0) => {
                self.discard(id)?;
                return Ok(Value::Null);
            }
            Ok(duration) => {
                self.update(id,json!({"duration":duration,"status":if interrupted {"Interrupted"} else {"Unsaved"}}))?;
            }
            Err(err) => {
                self.update(id, json!({"status":"Interrupted","error":err.to_string()}))?;
            }
        }
        Ok(json!(id))
    }

    pub fn discard(&self, id: &str) -> Result<()> {
        ensure!(self.get(id)?["pending"] == true, "Already saved");
        remove_if_present(&self.draft(id)?)?;
        let tx = self.db.unchecked_transaction()?;
        tx.execute("DELETE FROM embeddings WHERE id=?", [id])?;
        tx.execute("DELETE FROM search WHERE id=?", [id])?;
        tx.execute("DELETE FROM meetings WHERE id=?", [id])?;
        tx.commit()?;
        Ok(())
    }

    pub fn keep_audio(&self, id: &str) -> Result<()> {
        ensure!(self.get(id)?["pending"] == true, "Already saved");
        let target = self.audio(id)?;
        ensure!(!target.try_exists()?, "Recording already exists");
        fs::rename(self.draft(id)?, target)?;
        self.update(
            id,
            json!({"pending":false,"status":"Audio saved","error":""}),
        )?;
        Ok(())
    }

    pub fn keep_text(&self, id: &str, result: Value) -> Result<()> {
        ensure!(self.get(id)?["pending"] == true, "Already saved");
        ensure!(
            !items(&result["segments"]).is_empty(),
            "No speech detected. Check playback before discarding the audio."
        );
        // Commit the transcript before deleting the only copy of the recording.
        self.update(
            id,
            json!({"segments":result["segments"],"summary":result["summary"]}),
        )?;
        fs::remove_file(self.draft(id)?)?;
        self.update(
            id,
            json!({"audio":false,"pending":false,"status":"Notes only"}),
        )?;
        Ok(())
    }

    pub fn restore(&self) -> Result<()> {
        let settings = self.settings()?;
        let days = &settings["retention"];
        let retention = days
            .as_i64()
            .or_else(|| days.as_str()?.parse().ok())
            .unwrap_or_default();
        for m in items(&self.list("")?) {
            let Some(id) = m["id"].as_str() else { continue };
            let pending = m["pending"] == true;
            if pending && !self.draft(id)?.try_exists()? {
                if self.audio(id)?.try_exists()? {
                    self.update(id, json!({"pending":false,"status":"Audio saved"}))?;
                } else if !items(&m["segments"]).is_empty() {
                    self.update(
                        id,
                        json!({"audio":false,"pending":false,"status":"Notes only"}),
                    )?;
                } else {
                    self.discard(id)?;
                }
            } else if m["status"] == "Recording" && pending {
                self.finish(id, true)?;
            } else if m["status"] == "Processing" {
                self.update(id, json!({"status":"Retry processing"}))?;
            } else if !pending
                && m["audio"] == true
                && m["status"] == "Ready"
                && matches!(retention, 7 | 30 | 90)
                && m["start"]
                    .as_i64()
                    .is_some_and(|start| start < now() - retention * 86_400_000)
            {
                remove_if_present(&self.audio(id)?)?;
                self.update(id, json!({"audio":false,"status":"Notes only"}))?;
            }
        }
        Ok(())
    }
}
