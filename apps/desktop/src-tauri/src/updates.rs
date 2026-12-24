use crate::Desktop;
use anyhow::{bail, ensure, Context, Result};
use meetclerk_app::Application;
use parking_lot::{RwLock, RwLockReadGuard};
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tauri::{async_runtime, AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Default)]
pub struct Updates {
    pending: async_runtime::Mutex<Option<Pending>>,
    // Serialize the final idle check and installation with new recording, processing and model work.
    installing: RwLock<()>,
}

struct Pending {
    update: Update,
    package: Option<Vec<u8>>,
}

pub async fn request(app: &AppHandle, action: &str) -> Result<Value> {
    let desktop = app.state::<Desktop>();
    let mut pending = desktop.updates.pending.lock().await;
    if action == "checkUpdate" {
        if !pending.as_ref().is_some_and(|p| p.package.is_some()) {
            let updater = app
                .updater_builder()
                .timeout(Duration::from_secs(15))
                .build()?;
            *pending = updater.check().await?.map(|update| Pending {
                update,
                package: None,
            });
        }
        return Ok(json!({
            "current": app.package_info().version.to_string(),
            "available": pending.as_ref().map(|p| &p.update.version),
            "ready": pending.as_ref().is_some_and(|p| p.package.is_some())
        }));
    }

    let pending = pending.as_mut().context("Check for updates first.")?;
    if pending.package.is_some() {
        return Ok(Value::Null);
    }
    let mut received = 0u64;
    let mut last = Instant::now();
    pending.update.timeout = Some(Duration::from_secs(900));
    let bytes = pending
        .update
        .download(
            |chunk, total| {
                received += chunk as u64;
                if last.elapsed() >= Duration::from_millis(100) || Some(received) == total {
                    let _ = app.emit(
                        "update-progress",
                        json!({ "received": received, "total": total }),
                    );
                    last = Instant::now();
                }
            },
            || {
                let _ = app.emit("update-progress", json!({ "verifying": true }));
            },
        )
        .await?;
    pending.package = Some(bytes);
    Ok(Value::Null)
}

impl Updates {
    pub fn allow_work(&self) -> Result<RwLockReadGuard<'_, ()>> {
        self.installing
            .try_read()
            .context("Meetclerk is restarting to update.")
    }

    pub fn install(&self, app: &AppHandle, service: &Application) -> Result<Value> {
        let _guard = self
            .installing
            .try_write()
            .context("Wait for active work to finish before updating.")?;
        let pending = self
            .pending
            .try_lock()
            .context("Update still in progress.")?;
        let pending = pending.as_ref().context("Check for updates first.")?;
        let bytes = pending
            .package
            .as_ref()
            .context("Download the update first.")?;
        ensure!(service.idle(), "Finish recording before updating.");
        let state = service.snapshot()?;
        if state["meetings"]
            .as_array()
            .context("Cannot check meeting activity.")?
            .iter()
            .any(|m| m["status"] == "Processing")
            || state["models"]
                .as_array()
                .context("Cannot check model downloads.")?
                .iter()
                .any(|m| !m["progress"].is_null())
        {
            bail!("Finish processing and model downloads before updating.");
        }
        #[cfg(target_os = "linux")]
        ensure!(
            app.env().appimage.is_some(),
            "Run the installed AppImage to update."
        );
        ensure!(
            !cfg!(debug_assertions),
            "Install a release build to update."
        );
        pending.update.install(bytes)?;
        app.restart()
    }
}
