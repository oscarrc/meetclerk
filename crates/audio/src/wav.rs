use std::{
    fs::{File, OpenOptions},
    io::{ErrorKind, Read, Seek, Write},
    path::Path,
};

use super::RATE;
use anyhow::{ensure, Result};

const HEADER: usize = 44;
const FRAME: u32 = 4;
const BYTES_PER_SECOND: u32 = RATE * FRAME;

fn header(bytes: u32) -> [u8; HEADER] {
    let mut wav = [0; HEADER];
    wav[..4].copy_from_slice(b"RIFF");
    wav[4..8].copy_from_slice(&(bytes + 36).to_le_bytes());
    wav[8..16].copy_from_slice(b"WAVEfmt ");
    wav[16..20].copy_from_slice(&16u32.to_le_bytes());
    wav[20..22].copy_from_slice(&1u16.to_le_bytes());
    wav[22..24].copy_from_slice(&2u16.to_le_bytes());
    wav[24..28].copy_from_slice(&RATE.to_le_bytes());
    wav[28..32].copy_from_slice(&BYTES_PER_SECOND.to_le_bytes());
    wav[32..34].copy_from_slice(&(FRAME as u16).to_le_bytes());
    wav[34..36].copy_from_slice(&16u16.to_le_bytes());
    wav[36..40].copy_from_slice(b"data");
    wav[40..].copy_from_slice(&bytes.to_le_bytes());
    wav
}

pub struct Wav {
    file: File,
    bytes: u32,
    synced: u32,
}

impl Wav {
    pub fn create(path: &Path) -> Result<Self> {
        let mut options = OpenOptions::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.write(true).create_new(true).open(path)?;
        file.write_all(&header(0))?;
        Ok(Self {
            file,
            bytes: 0,
            synced: 0,
        })
    }

    pub fn append(&mut self, pcm: &[u8]) -> Result<()> {
        ensure!(
            pcm.len() <= (u32::MAX - 36 - self.bytes) as usize,
            "WAV file reached 4 GB. Start a new recording."
        );
        self.file.write_all(pcm)?;
        self.bytes += pcm.len() as u32;
        if self.bytes - self.synced >= BYTES_PER_SECOND {
            self.checkpoint()?;
        }
        Ok(())
    }

    pub fn checkpoint(&mut self) -> Result<f64> {
        self.file.rewind()?;
        self.file.write_all(&header(self.bytes))?;
        self.file.seek(std::io::SeekFrom::End(0))?;
        self.file.sync_data()?;
        self.synced = self.bytes;
        Ok(self.bytes as f64 / BYTES_PER_SECOND as f64)
    }
}

/// Repair an interrupted recording using complete stereo frames, never the stale declared length.
pub fn recover(path: &Path) -> Result<f64> {
    let mut file = match OpenOptions::new().read(true).write(true).open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(0.0),
        Err(e) => return Err(e.into()),
    };
    let len = file.metadata()?.len();
    if len < HEADER as u64 {
        return Ok(0.0);
    }
    let mut recorded = [0; HEADER];
    file.read_exact(&mut recorded)?;
    ensure!(
        &recorded[..4] == b"RIFF" && recorded[8..40] == header(0)[8..40],
        "Unexpected recording format."
    );
    let bytes = u32::try_from(len - HEADER as u64)?;
    ensure!(bytes <= u32::MAX - 36, "Oversized recording");
    let full = bytes - bytes % FRAME;
    if bytes != full {
        file.set_len(HEADER as u64 + full as u64)?;
    }
    Wav {
        file,
        bytes: full,
        synced: 0,
    }
    .checkpoint()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn repair_keeps_complete_frames_and_refuses_other_files() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("draft.wav");
        assert_eq!(recover(&path)?, 0.0);
        let mut wav = Wav::create(&path)?;
        assert!(Wav::create(&path).is_err());
        wav.append(&vec![1; BYTES_PER_SECOND as usize])?;
        assert_eq!(fs::read(&path)?[..HEADER], header(BYTES_PER_SECOND));
        wav.file.write_all(&[2; 7])?;
        drop(wav);
        let size = BYTES_PER_SECOND + 4;
        assert_eq!(recover(&path)?, size as f64 / BYTES_PER_SECOND as f64);
        let data = fs::read(&path)?;
        assert_eq!(data.len(), HEADER + size as usize);
        assert_eq!(data[..HEADER], header(size));
        fs::write(&path, [1; 100])?;
        assert!(recover(&path).is_err());
        assert_eq!(fs::read(&path)?, [1; 100]);
        Ok(())
    }
}
