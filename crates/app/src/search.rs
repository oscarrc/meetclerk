use crate::{inference::Engine, models};
use anyhow::{Context, Result};
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::{collections::HashMap, path::Path};

#[derive(Default)]
pub struct Search {
    model: Option<(String, Engine)>,
}

fn passages(m: &Value) -> Vec<(Value, String)> {
    let mut result = Vec::new();
    for (start, text) in ["title", "summary", "notes"]
        .into_iter()
        .map(|k| (Value::Null, &m[k]))
        .chain(
            m["segments"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|s| (s["start"].clone(), &s["text"])),
        )
    {
        let chars: Vec<_> = text.as_str().unwrap_or("").trim().chars().collect();
        for part in chars.chunks(360) {
            result.push((start.clone(), part.iter().collect()));
        }
    }
    result
}
impl Search {
    pub fn related(
        &mut self,
        dir: &Path,
        models: &models::Models,
        id: &str,
        q: &str,
    ) -> Result<Vec<Value>> {
        let Some(path) = models.embedding(id)? else {
            self.model = None;
            return Ok(vec![]);
        };
        let m = models::lookup(id)?;
        let hash = m["sha256"].as_str().context("missing model")?;
        let threshold = m["threshold"].as_f64().context("invalid embedder")? as f32;
        if self.model.as_ref().is_none_or(|(key, _)| key != hash) {
            self.model = None;
            models::verify(&path, m)?;
            self.model = Some((hash.into(), Engine::load(&path)?));
        }
        let engine = &self.model.as_ref().unwrap().1;
        let mut db = Connection::open(dir.join("library.sqlite"))?;
        db.busy_timeout(std::time::Duration::from_secs(5))?;
        let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        if !tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM embedding_index WHERE id=1 AND model=?)",
            [hash],
            |r| r.get::<_, bool>(0),
        )? {
            tx.execute("DELETE FROM embeddings", [])?;
            tx.execute("INSERT OR REPLACE INTO embedding_index VALUES(1,?)", [hash])?;
        }
        tx.commit()?;
        let rows = db
            .prepare(
                "SELECT id,data FROM meetings m WHERE NOT json_extract(data,'$.pending')
             AND NOT EXISTS(SELECT 1 FROM embeddings e WHERE e.id=m.id)",
            )?
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (key, raw) in rows {
            let meeting: Value = serde_json::from_str(&raw)?;
            let mut vectors = vec![];
            for (start, text) in passages(&meeting) {
                let bytes: Vec<u8> = engine
                    .embed(&text)?
                    .into_iter()
                    .flat_map(f32::to_le_bytes)
                    .collect();
                vectors.push((start, bytes));
            }
            // Never put stale text back into the index after a concurrent edit or discard.
            let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            if tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM meetings WHERE id=? AND data=?)",
                params![key, raw],
                |r| r.get::<_, bool>(0),
            )? {
                for (i, (start, bytes)) in vectors.iter().enumerate() {
                    tx.execute(
                        "INSERT OR REPLACE INTO embeddings VALUES(?,?,?,?)",
                        params![key, i, start.as_f64(), bytes],
                    )?;
                }
            }
            tx.commit()?;
        }
        if q.is_empty() {
            return Ok(vec![]);
        }
        let v = engine.embed(&q.chars().take(360).collect::<String>())?;
        let mut best = HashMap::<String, (f32, Option<f64>)>::new();
        let mut statement = db.prepare("SELECT id,start,vector FROM embeddings")?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            let data = row.get_ref(2)?.as_blob()?;
            if data.len() != v.len() * 4 {
                continue;
            }
            let score = v
                .iter()
                .zip(data.as_chunks::<4>().0)
                .map(|(x, b)| x * f32::from_le_bytes(*b))
                .sum::<f32>();
            if score > threshold {
                let entry = best.entry(row.get(0)?).or_default();
                if entry.0 < score {
                    *entry = (score, row.get(1)?);
                }
            }
        }
        let mut ranked: Vec<_> = best.into_iter().collect();
        ranked.sort_by(|a, b| b.1 .0.total_cmp(&a.1 .0));
        let cutoff = ranked.first().map_or(0., |r| r.1 .0 * 0.7);
        Ok(ranked
            .into_iter()
            .take(8)
            .filter(|r| r.1 .0 >= cutoff)
            .map(|(id, (_, start))| json!({"id":id,"start":start,"related":true}))
            .collect())
    }
}

impl crate::Application {
    pub fn search(&self, q: &str) -> Result<Value> {
        if !q.chars().any(char::is_alphanumeric) {
            return Ok(json!([]));
        }
        let meetings = self.library.lock().list(q)?;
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
            let Some(mut search) = self
                .search
                .try_lock_for(std::time::Duration::from_millis(300))
            else {
                return Ok(json!(hits));
            };
            if let Ok(related) = search.related(
                &self.dir,
                &self.models,
                self.settings()?["embedder"].as_str().unwrap_or("keyword"),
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
}
