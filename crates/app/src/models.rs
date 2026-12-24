use anyhow::{bail, ensure, Context, Result};
use parking_lot::Mutex;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::LazyLock,
};

static CATALOG: LazyLock<Vec<Value>> =
    LazyLock::new(|| serde_json::from_str(include_str!("../models.json")).unwrap());
pub fn lookup(id: &str) -> Result<&'static Value> {
    CATALOG
        .iter()
        .find(|m| m["id"] == id)
        .context("Choose a supported model.")
}
pub fn verify(path: &Path, m: &Value) -> Result<()> {
    let mut hash = Sha256::new();
    std::io::copy(&mut fs::File::open(path)?, &mut hash)?;
    ensure!(
        format!("{:x}", hash.finalize()) == m["sha256"],
        "Integrity check failed for {}.",
        m["name"]
    );
    Ok(())
}
pub struct Models {
    dir: PathBuf,
    progress: Mutex<HashMap<String, f64>>,
    pub processing: Mutex<()>,
}
impl Models {
    pub fn new(dir: &Path) -> Result<Self> {
        let dir = dir.join("models");
        fs::create_dir_all(&dir)?;
        Ok(Self {
            dir,
            progress: Mutex::default(),
            processing: Mutex::default(),
        })
    }
    fn installed(&self, m: &Value) -> bool {
        m["builtIn"] == true
            || self
                .dir
                .join(m["file"].as_str().unwrap())
                .metadata()
                .is_ok_and(|f| Some(f.len()) == m["bytes"].as_u64())
    }
    pub fn list(&self) -> Vec<Value> {
        let progress = self.progress.lock();
        CATALOG
            .iter()
            .cloned()
            .map(|mut m| {
                m["installed"] = json!(self.installed(&m));
                m["progress"] = json!(progress.get(m["id"].as_str().unwrap()));
                m
            })
            .collect()
    }
    pub fn embedding(&self, id: &str) -> Result<Option<PathBuf>> {
        let model = lookup(id)?;
        ensure!(model["kind"] == "embedder", "Choose a search model.");
        if model["builtIn"] == true || !self.installed(model) {
            return Ok(None);
        }
        Ok(Some(
            self.dir.join(
                model["file"]
                    .as_str()
                    .context("Missing search model file")?,
            ),
        ))
    }
    pub fn file(&self, settings: &Value, kind: &str) -> Result<PathBuf> {
        self.file_by_id(settings[kind].as_str().context("Missing model")?, kind)
    }
    pub fn speech_detector(&self) -> Option<PathBuf> {
        self.file_by_id("silero", "detector").ok()
    }
    pub fn file_by_id(&self, id: &str, kind: &str) -> Result<PathBuf> {
        let m = lookup(id)?;
        ensure!(
            m["kind"] == kind && self.installed(m),
            "Download {} in Settings first.",
            m["name"]
        );
        let path = self
            .dir
            .join(m["file"].as_str().context("No file for this model")?);
        verify(&path, m)?;
        Ok(path)
    }
    pub fn remove(&self, id: &str) -> Result<()> {
        let _guard = self.processing.try_lock().context("Models in use.")?;
        let progress = self.progress.lock();
        ensure!(!progress.contains_key(id), "Download in progress.");
        let model = lookup(id)?;
        ensure!(model["builtIn"] != true, "Built-in model");
        for suffix in ["", ".part", ".import"] {
            let path = self
                .dir
                .join(format!("{}{suffix}", model["file"].as_str().unwrap()));
            if path.exists() {
                fs::remove_file(path)?;
            }
        }
        Ok(())
    }
    pub fn install(&self, id: &str, source: Option<PathBuf>, notify: impl Fn()) -> Result<()> {
        let m = lookup(id)?;
        ensure!(m["builtIn"] != true, "Built-in model");
        if self.installed(m) {
            return Ok(());
        }
        let file = m["file"].as_str().unwrap();
        let size = m["bytes"].as_u64().unwrap();
        let target = self.dir.join(file);
        let partial = self.dir.join(format!("{file}.part"));
        let temp = if source.is_some() {
            self.dir.join(format!("{file}.import"))
        } else {
            partial.clone()
        };
        {
            let mut p = self.progress.lock();
            if p.contains_key(id) {
                bail!("Already downloading.")
            }
            p.insert(id.into(), 0.);
        }
        notify();
        let result = (|| -> Result<()> {
            if let Some(path) = &source {
                ensure!(path.metadata()?.len() == size, "Choose {file}.");
                fs::copy(path, &temp)?;
            } else {
                let mut offset = temp.metadata().map_or(0, |x| x.len());
                if offset >= size {
                    offset = 0;
                }
                let url = match m["url"].as_str() {
                    Some(url) => url.to_owned(),
                    None => format!(
                        "https://huggingface.co/{}/{file}",
                        m["repository"]
                            .as_str()
                            .context("Missing model repository")?
                    ),
                };
                let mut request = reqwest::blocking::Client::builder()
                    .timeout(std::time::Duration::from_secs(1800))
                    .build()?
                    .get(url);
                if offset > 0 {
                    request = request.header("Range", format!("bytes={offset}-"));
                }
                let mut response = request.send()?.error_for_status()?;
                if response.status() == 206 {
                    ensure!(
                        response
                            .headers()
                            .get("content-range")
                            .and_then(|v| v.to_str().ok())
                            .is_some_and(|s| s.starts_with(&format!("bytes {offset}-"))),
                        "Unexpected download range"
                    );
                } else {
                    offset = 0;
                }
                let mut dest = fs::OpenOptions::new()
                    .create(true)
                    .write(true)
                    .truncate(offset == 0)
                    .append(offset > 0)
                    .open(&temp)?;
                let mut buf = vec![0; 128 * 1024];
                let mut percent = 0;
                loop {
                    let n = response.read(&mut buf)?;
                    if n == 0 {
                        break;
                    }
                    offset += n as u64;
                    ensure!(offset <= size, "Unexpected model size");
                    dest.write_all(&buf[..n])?;
                    if offset * 100 / size > percent {
                        percent = offset * 100 / size;
                        self.progress
                            .lock()
                            .insert(id.into(), percent as f64 / 100.);
                        notify();
                    }
                }
            }
            ensure!(
                temp.metadata()?.len() == size,
                "Incomplete download. Retry to resume."
            );
            verify(&temp, m)?;
            fs::rename(&temp, &target)?;
            if source.is_some() {
                let _ = fs::remove_file(&partial);
            }
            Ok(())
        })();
        if source.is_some() || temp.metadata().is_ok_and(|f| f.len() >= size) {
            let _ = fs::remove_file(temp);
        }
        self.progress.lock().remove(id);
        notify();
        result
    }
}
