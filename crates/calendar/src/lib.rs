mod ics;
mod providers;

use anyhow::{bail, ensure, Context, Result};
use chrono::{DateTime, Months, Utc};
use parking_lot::{Mutex, RwLock};
use reqwest::{blocking::Client, redirect::Policy, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    time::Duration,
};
use tempfile::NamedTempFile;

const MAX_BYTES: u64 = 10 * 1024 * 1024;
const MAX_EVENTS: usize = 10_000;

#[derive(Clone, Serialize, Deserialize)]
struct Source {
    id: String,
    #[serde(rename = "type")]
    kind: String,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<PathBuf>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    // Keep old Electron ciphertext intact. Rust uses a native keyring entry per source.
    #[serde(skip_serializing_if = "Option::is_none")]
    encrypted: Option<String>,
    #[serde(skip)]
    session: Option<Value>,
    events: Vec<Value>,
}

#[derive(Clone, Copy)]
struct Window {
    from: DateTime<Utc>,
    to: DateTime<Utc>,
}

impl Window {
    fn now() -> Self {
        let now = Utc::now();
        Self {
            from: now - Months::new(6),
            to: now + Months::new(12),
        }
    }
}

impl Source {
    fn entry(&self) -> Result<keyring::Entry> {
        Ok(keyring::Entry::new(
            "app.meetclerk.desktop.calendar",
            &self.id,
        )?)
    }

    fn credentials(&self) -> Result<Value> {
        if let Some(value) = &self.session {
            return Ok(value.clone());
        }
        Ok(serde_json::from_str(&self.entry()?.get_password()?)?)
    }

    fn persist_credentials(&self, value: &Value) -> Result<()> {
        self.entry()?.set_password(&value.to_string())?;
        Ok(())
    }

    fn sync(&mut self, http: &Client, access: Option<String>) -> Result<()> {
        let window = Window::now();
        let mut events = match self.kind.as_str() {
            "file" => {
                let file = fs::File::open(self.path.as_ref().context("Missing file")?)?;
                ensure!(file.metadata()?.is_file(), "Invalid calendar file");
                ics::parse(&limited(file)?, window)?
            }
            "webcal" => {
                let secret = self.credentials()?;
                let url = feed_url(secret.as_str().context("Missing feed")?)?;
                ics::parse(&download(http, url)?, window)?
            }
            kind => {
                let provider = providers::Provider::new(kind)?;
                let token = if let Some(token) = access {
                    token
                } else {
                    let previous = self.credentials()?;
                    let (token, secret) = provider.renew(http, previous.clone())?;
                    if self.session.is_some() {
                        self.session = Some(secret);
                    } else if secret != previous {
                        // A locked keyring must not turn a saved calendar into a temporary one.
                        self.persist_credentials(&secret)?;
                    }
                    token
                };
                provider.events(http, &token, window)?
            }
        };
        for event in &mut events {
            ensure!(
                event["end"].as_i64().context("Missing end")?
                    >= event["start"].as_i64().context("Missing start")?,
                "Invalid event time"
            );
            let key = event
                .as_object_mut()
                .unwrap()
                .remove("key")
                .context("Missing event ID")?;
            let hash = Sha256::digest(serde_json::to_vec(&(&self.id, key))?);
            event["id"] = json!(format!("{hash:x}"));
            event["sourceId"] = json!(self.id);
        }
        self.events = events;
        self.error = None;
        Ok(())
    }

    fn forget(&self) -> Result<()> {
        if self.kind != "file" && self.encrypted.is_none() && self.session.is_none() {
            match self.entry()?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => (),
                Err(e) => return Err(e.into()),
            }
        }
        Ok(())
    }
}

pub struct Calendar {
    path: PathBuf,
    sources: RwLock<Vec<Source>>,
    // Serialize writes and token rotations while allowing state reads during OAuth/network waits.
    writer: Mutex<()>,
}

impl Calendar {
    pub fn open(dir: &Path) -> Result<Self> {
        let path = dir.join("calendars.json");
        let sources = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(e) => return Err(e.into()),
        };
        Ok(Self {
            path,
            sources: RwLock::new(sources),
            writer: Mutex::new(()),
        })
    }

    fn save(&self, next: Vec<Source>) -> Result<()> {
        let mut temp = NamedTempFile::new_in(self.path.parent().unwrap())?;
        let persisted: Vec<_> = next.iter().filter(|s| s.session.is_none()).collect();
        serde_json::to_writer(&mut temp, &persisted)?;
        temp.as_file().sync_all()?;
        temp.persist(&self.path)?;
        *self.sources.write() = next;
        Ok(())
    }

    pub fn list(&self) -> Result<Value> {
        let state = self.sources.read();
        let sources: Vec<_> = state
            .iter()
            .map(|s| {
                let mut view = json!({"id":s.id,"type":s.kind,"name":s.name});
                if s.session.is_some() {
                    view["temporary"] = json!(true);
                }
                if let Some(e) = &s.error {
                    view["error"] = json!(e);
                }
                view
            })
            .collect();
        let mut events: Vec<_> = state.iter().flat_map(|s| &s.events).collect();
        events.sort_by_key(|event| event["start"].as_i64());
        Ok(json!({"sources":sources,"events":events}))
    }

    pub fn add(&self, kind: &str, value: &str) -> Result<()> {
        let _guard = self.writer.lock();
        ensure!(!value.trim().is_empty(), "Choose a calendar source.");
        let mut next = self.sources.read().clone();
        let mut source = Source {
            id: uuid::Uuid::new_v4().to_string(),
            kind: kind.to_owned(),
            name: String::new(),
            path: None,
            error: None,
            encrypted: None,
            session: None,
            events: vec![],
        };
        let http = http_client()?;
        let mut access = None;
        match kind {
            "file" => {
                let path = Path::new(value);
                ensure!(
                    path.is_absolute() && value.to_ascii_lowercase().ends_with(".ics"),
                    "Choose an .ics file."
                );
                ensure!(
                    !next.iter().any(|s| s.path.as_deref() == Some(path)),
                    "This file is already connected. Refresh it to load changes."
                );
                source.path = Some(path.to_owned());
                source.name = path.file_name().unwrap().to_string_lossy().to_string();
            }
            "webcal" => {
                let url = feed_url(value.trim())?;
                ensure!(
                    !next.iter().any(|s| s.kind == "webcal"
                        && s.encrypted.is_none()
                        && s.credentials().is_ok_and(|v| v == url.as_str())),
                    "This feed is already connected. Refresh it to load changes."
                );
                source.name = url.host_str().unwrap().to_owned();
                source.session = Some(json!(url.as_str()));
            }
            _ => {
                let provider = providers::Provider::new(kind)?;
                source.name = provider.name.to_owned();
                let (token, credentials) = provider.connect(&http, value.trim())?;
                access = Some(token);
                source.session = Some(credentials);
            }
        }
        source.sync(&http, access).map_err(|_| {
            anyhow::anyhow!(if matches!(kind, "file" | "webcal") {
                "Could not load calendar. Check the source and use an iCalendar feed under 10 MB."
            } else {
                "Could not read the primary calendar. Check API access and permissions."
            })
        })?;
        if source
            .session
            .as_ref()
            .is_some_and(|s| source.persist_credentials(s).is_ok())
        {
            source.session = None;
        }
        next.push(source.clone());
        if let Err(e) = self.save(next) {
            let _ = source.forget();
            return Err(e);
        }
        Ok(())
    }

    pub fn remove(&self, id: &str) -> Result<()> {
        let _guard = self.writer.lock();
        let mut next = self.sources.read().clone();
        if let Some(index) = next.iter().position(|s| s.id == id) {
            let source = next.remove(index);
            source.forget()?;
            self.save(next)?;
        }
        Ok(())
    }

    pub fn refresh(&self) -> Result<()> {
        let _guard = self.writer.lock();
        let mut next = self.sources.read().clone();
        if next.is_empty() {
            return Ok(());
        }
        let http = http_client()?;
        for source in &mut next {
            if source.encrypted.is_some() {
                source.error = Some(
                    "Reconnect this calendar to sync with the new app. Showing saved events."
                        .into(),
                );
            } else if source.sync(&http, None).is_err() {
                source.error = Some("Could not refresh. Showing saved events.".into());
            }
        }
        self.save(next)
    }
}

fn http_client() -> Result<Client> {
    Ok(Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(Policy::none())
        .build()?)
}

fn limited(reader: impl Read) -> Result<String> {
    let mut text = String::new();
    reader.take(MAX_BYTES + 1).read_to_string(&mut text)?;
    ensure!(text.len() as u64 <= MAX_BYTES, "Calendar exceeds 10 MB.");
    Ok(text)
}

fn feed_url(value: &str) -> Result<Url> {
    let value = match value.split_once("://") {
        Some((scheme, rest))
            if matches!(scheme.to_ascii_lowercase().as_str(), "webcal" | "webcals") =>
        {
            format!("https://{rest}")
        }
        _ => value.to_owned(),
    };
    let url = Url::parse(&value).context("Enter a Webcal or HTTPS calendar link.")?;
    ensure!(
        url.scheme() == "https"
            && url.has_host()
            && url.username().is_empty()
            && url.password().is_none(),
        "Enter a Webcal or HTTPS calendar link."
    );
    Ok(url)
}

fn download(http: &Client, mut url: Url) -> Result<String> {
    for _ in 0..=5 {
        let res = http.get(url.clone()).send()?;
        if res.status().is_redirection() {
            let location = res
                .headers()
                .get("location")
                .context("Missing redirect")?
                .to_str()?;
            url = feed_url(url.join(location)?.as_str())?;
        } else {
            return limited(res.error_for_status()?);
        }
    }
    bail!("Too many calendar redirects.")
}

#[cfg(test)]
mod tests;
