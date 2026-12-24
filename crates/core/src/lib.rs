//! SQLite and recording lifecycle shared by the desktop and stdio MCP server.
mod drafts;
mod mcp;
pub use mcp::mcp;

use anyhow::{Context, Result, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

pub struct Library {
    db: Connection,
    dir: PathBuf,
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn merge(dest: &mut Value, patch: Value) -> Result<()> {
    dest.as_object_mut()
        .context("Expected a stored object")?
        .extend(patch.as_object().context("Expected an object")?.clone());
    Ok(())
}

fn items(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}

fn digest(token: &str) -> String {
    format!("{:x}", Sha256::digest(token.as_bytes()))
}

impl Library {
    pub fn open(dir: &Path) -> Result<Self> {
        fs::create_dir_all(dir)?;
        let db = Connection::open(dir.join("library.sqlite"))?;
        db.execute_batch(include_str!("schema.sql"))?;
        db.execute("DELETE FROM dismissed_events WHERE ends_at<=?", [now()])?;
        Ok(Self {
            db,
            dir: dir.to_owned(),
        })
    }

    pub fn get(&self, id: &str) -> Result<Value> {
        self.db
            .query_row("SELECT data FROM meetings WHERE id=?", [id], |r| r.get(0))
            .optional()?
            .context("Meeting unavailable")
    }

    fn save(&self, m: Value) -> Result<Value> {
        let id = m["id"].as_str().context("Meeting ID required")?;
        let body = std::iter::once(&m["title"])
            .chain(items(&m["participants"]))
            .chain([&m["notes"], &m["summary"]])
            .chain(items(&m["segments"]).iter().map(|s| &s["text"]))
            .filter_map(Value::as_str)
            .collect::<Vec<_>>()
            .join("\n");
        let tx = self.db.unchecked_transaction()?;
        tx.execute(
            "INSERT OR REPLACE INTO meetings VALUES(?,?)",
            params![id, m],
        )?;
        tx.execute("DELETE FROM embeddings WHERE id=?", [id])?;
        tx.execute("DELETE FROM search WHERE id=?", [id])?;
        tx.execute("INSERT INTO search VALUES(?,?)", [id, &body])?;
        tx.commit()?;
        Ok(m)
    }

    pub fn list(&self, query: &str) -> Result<Value> {
        let terms = query
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .map(|w| format!("\"{w}\"*"))
            .collect::<Vec<_>>()
            .join(" AND ");
        let mut stmt = self.db.prepare(
            "SELECT data FROM meetings WHERE ?1='' OR id IN
             (SELECT id FROM search WHERE search MATCH ?1)
             ORDER BY json_extract(data,'$.start') DESC",
        )?;
        let rows = stmt
            .query_map([terms], |r| r.get(0))?
            .collect::<rusqlite::Result<Vec<Value>>>()?;
        Ok(Value::Array(rows))
    }

    pub fn begin(&self, data: Value) -> Result<Value> {
        let title = data["title"].as_str().unwrap_or_default().trim();
        let event = &data["event"];
        let test = data["test"] == true;
        let mut m = json!({
            "id":Uuid::new_v4().to_string(),
            "title":if title.is_empty() {"Quick recording"} else {title},
            "start":now(),"participants":items(&event["participants"]),
            "private":event["private"]==true || test, "test":test,
            "pending":true,"status":"Recording","notes":"","summary":"",
            "segments":[],"duration":0,"audio":true
        });
        for (src, dst) in [("id", "eventId"), ("sourceId", "sourceId"), ("end", "end")] {
            if let Some(value) = event.get(src) {
                m[dst] = value.clone();
            }
        }
        self.save(m)
    }

    pub fn update(&self, id: &str, patch: Value) -> Result<Value> {
        ensure!(patch.get("id").is_none(), "Cannot change the meeting ID");
        let mut m = self.get(id)?;
        merge(&mut m, patch)?;
        self.save(m)
    }

    pub fn settings(&self) -> Result<Value> {
        let mut settings = json!({
            "transcriber": "tiny", "summarizer": "extractive", "language": "auto",
            "embedder": "multilingual", "auto": [], "excluded": [],
            "liveTranscription": true, "distinguishSpeakers": false
        });
        if let Some(saved) = self
            .db
            .query_row("SELECT data FROM settings WHERE id=1", [], |row| row.get(0))
            .optional()?
        {
            merge(&mut settings, saved)?;
        }
        Ok(settings)
    }

    pub fn configure(&self, patch: Value) -> Result<()> {
        let mut settings = self.settings()?;
        merge(&mut settings, patch)?;
        self.db
            .execute("INSERT OR REPLACE INTO settings VALUES(1,?)", [settings])?;
        Ok(())
    }

    pub fn recorded_events(&self) -> Result<Value> {
        let mut stmt = self.db.prepare(
            "SELECT json_extract(data,'$.eventId') AS event FROM meetings WHERE event IS NOT NULL
             UNION SELECT id FROM dismissed_events WHERE ends_at > ?",
        )?;
        let rows = stmt
            .query_map([now()], |r| r.get(0))?
            .collect::<rusqlite::Result<Vec<String>>>()?;
        Ok(json!(rows))
    }

    pub fn grant(&self, name: &str, transcripts: bool) -> Result<String> {
        let mut bytes = [0; 32];
        getrandom::fill(&mut bytes)
            .map_err(|e| anyhow::anyhow!("Unable to generate access token: {e}"))?;
        let token = bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
        self.db.execute(
            "INSERT INTO clients VALUES(?,?,?,?)",
            params![
                Uuid::new_v4().to_string(),
                name,
                digest(&token),
                transcripts
            ],
        )?;
        Ok(token)
    }

    pub fn revoke(&self, id: &str) -> Result<()> {
        self.db.execute("DELETE FROM clients WHERE id=?", [id])?;
        Ok(())
    }

    pub fn clients(&self) -> Result<Value> {
        Ok(self.db.query_row("SELECT json_group_array(json_object('id',id,'name',name,'transcripts',transcripts)) FROM clients",[],|r|r.get(0))?)
    }

    pub fn activity(&self) -> Result<Value> {
        Ok(self.db.query_row(
            "SELECT json_group_array(json_object('at',at,'client',client,'tool',tool))
            FROM (SELECT * FROM activity ORDER BY at DESC LIMIT 20)",
            [],
            |r| r.get(0),
        )?)
    }

    fn access(&self, token: &str, tool: &str) -> Result<bool> {
        let (name, transcripts): (String, bool) = self
            .db
            .query_row(
                "SELECT name,transcripts FROM clients WHERE hash=?",
                [digest(token)],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .context("Access disabled or revoked")?;
        self.db.execute(
            "INSERT INTO activity VALUES(?,?,?)",
            params![now(), name, tool],
        )?;
        Ok(transcripts)
    }
}
