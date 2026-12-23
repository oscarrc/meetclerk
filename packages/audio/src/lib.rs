//! Two mono inputs, one recoverable 16 kHz stereo WAV. The microphone is on the left.
#[cfg(any(target_os = "windows", target_os = "macos", test))]
mod resample;
mod wav;
pub use wav::recover;
#[cfg(target_os = "linux")]
#[path = "pulse.rs"]
mod platform;
#[cfg(any(target_os = "windows", target_os = "macos"))]
#[path = "native.rs"]
mod platform;

use std::{
    collections::VecDeque,
    path::Path,
    sync::mpsc::{sync_channel, Receiver, SyncSender},
    thread::{self, JoinHandle},
};

use anyhow::{anyhow, Result};
use serde_json::{json, Value};

const RATE: u32 = 16_000;
const INPUTS: [&str; 2] = ["Microphone", "System audio"];

enum Message {
    Samples(usize, Vec<i16>),
    Warning(String),
    Pause(bool, SyncSender<()>),
}

pub struct Recorder {
    sources: Option<platform::Sources>,
    tx: Option<SyncSender<Message>>,
    writer: Option<JoinHandle<Result<f64>>>,
}

impl Recorder {
    pub fn start(path: &Path, emit: impl Fn(Value) + Send + Sync + 'static) -> Result<Self> {
        let wav = wav::Wav::create(path)?;
        let (tx, rx) = sync_channel(128);
        let writer = thread::Builder::new()
            .name("recording".into())
            .spawn(move || record(wav, rx, emit))?;
        let sources = match platform::Sources::start(&tx) {
            Ok(sources) => sources,
            Err(error) => {
                drop(tx);
                let _ = writer.join();
                let _ = std::fs::remove_file(path);
                return Err(error);
            }
        };
        Ok(Self {
            sources: Some(sources),
            tx: Some(tx),
            writer: Some(writer),
        })
    }

    pub fn pause(&self, paused: bool) {
        let (ack, done) = sync_channel(1);
        if let Some(tx) = &self.tx {
            if tx.send(Message::Pause(paused, ack)).is_ok() {
                let _ = done.recv();
            }
        }
    }

    pub fn stop(mut self) -> Result<f64> {
        self.finish()
    }

    fn finish(&mut self) -> Result<f64> {
        // Close both sources first. The writer drains queued samples before finalizing the header.
        self.sources.take();
        self.tx.take();
        match self.writer.take() {
            Some(writer) => writer
                .join()
                .map_err(|_| anyhow!("Recording worker failed"))?,
            None => Ok(0.0),
        }
    }
}

impl Drop for Recorder {
    fn drop(&mut self) {
        let _ = self.finish();
    }
}

#[derive(Default)]
struct Mixer {
    pending: [VecDeque<i16>; 2],
    peaks: [u16; 2],
    frames: u32,
}

impl Mixer {
    fn flush(
        &mut self,
        final_batch: bool,
        wav: &mut wav::Wav,
        emit: &impl Fn(Value),
    ) -> Result<()> {
        let [left, right] = &self.pending;
        let longest = left.len().max(right.len());
        // With a stalled device, keep the other channel moving after half a second.
        let count = if final_batch {
            longest
        } else {
            left.len()
                .min(right.len())
                .max(longest.saturating_sub(RATE as usize / 2))
        };
        if count == 0 {
            return Ok(());
        }

        let mut pcm = Vec::with_capacity(count * 4);
        for _ in 0..count {
            for (queue, peak) in self.pending.iter_mut().zip(&mut self.peaks) {
                let sample = queue.pop_front().unwrap_or_default();
                pcm.extend_from_slice(&sample.to_le_bytes());
                *peak = (*peak).max(sample.unsigned_abs());
            }
        }
        wav.append(&pcm)?;
        self.frames += count as u32;
        if self.frames >= RATE / 15 {
            emit(json!({"levels": self.peaks.map(|p| (p as f32 / 32768.0).sqrt())}));
            self.peaks = [0; 2];
            self.frames = 0;
        }
        Ok(())
    }
}

fn record(mut wav: wav::Wav, rx: Receiver<Message>, emit: impl Fn(Value)) -> Result<f64> {
    let mut mixer = Mixer::default();
    let mut paused = false;
    let capture = || -> Result<f64> {
        for message in rx {
            match message {
                Message::Samples(index, samples) => {
                    if !paused {
                        mixer.pending[index].extend(samples);
                        mixer.flush(false, &mut wav, &emit)?;
                    }
                }
                Message::Warning(warning) => emit(json!({"warning":warning})),
                Message::Pause(value, ack) => {
                    paused = value;
                    if paused {
                        mixer.flush(true, &mut wav, &emit)?;
                        wav.checkpoint()?;
                        mixer = Mixer::default();
                    }
                    let _ = ack.send(());
                }
            }
        }
        mixer.flush(true, &mut wav, &emit)?;
        wav.checkpoint()
    };
    capture().inspect_err(|error| emit(json!({"warning":format!("Audio stopped saving. {error}")})))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn keeps_healthy_channel_when_peer_stalls_and_discards_paused_frames() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("draft.wav");
        let (tx, rx) = sync_channel(8);
        let (ack, done) = sync_channel(2);
        let count = RATE as usize / 2 + 5;
        tx.send(Message::Samples(0, vec![1; count])).unwrap();
        tx.send(Message::Pause(true, ack.clone())).unwrap();
        tx.send(Message::Samples(0, vec![42; 4])).unwrap();
        tx.send(Message::Pause(false, ack)).unwrap();
        tx.send(Message::Samples(1, vec![3; 7])).unwrap();
        drop(tx);
        let duration = record(wav::Wav::create(&path)?, rx, |_| {})?;
        assert_eq!(done.try_iter().count(), 2);
        assert_eq!(duration, (count + 7) as f64 / RATE as f64);
        let data = fs::read(path)?;
        let (first, last) = data[44..].split_at(4 * count);
        assert_eq!(first, [1, 0, 0, 0].repeat(count));
        assert_eq!(last, [0, 0, 3, 0].repeat(7));
        Ok(())
    }
}
