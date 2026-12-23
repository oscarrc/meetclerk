use anyhow::{Context, Result};
use std::{env, path::PathBuf};

fn main() -> Result<()> {
    let dir = env::args()
        .skip(1)
        .find_map(|arg| arg.strip_prefix("--user-data-dir=").map(PathBuf::from))
        .or_else(|| dirs::config_dir().map(|dir| dir.join("Meetclerk")))
        .context("Unable to locate the Meetclerk profile")?;
    meetclerk_core::mcp(&dir)
}
