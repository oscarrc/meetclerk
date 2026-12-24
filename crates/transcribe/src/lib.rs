use anyhow::{ensure, Result};
use std::path::Path;
pub const RATE: usize = 16000;
pub const SOURCES: [&str; 2] = ["You", "Others"];

pub fn open(path: &Path) -> Result<hound::WavReader<std::io::BufReader<std::fs::File>>> {
    let reader = hound::WavReader::open(path)?;
    let spec = reader.spec();
    ensure!(
        spec.sample_rate == RATE as u32
            && spec.bits_per_sample == 16
            && (1..=2).contains(&spec.channels),
        "Expected 16 kHz PCM"
    );
    Ok(reader)
}
