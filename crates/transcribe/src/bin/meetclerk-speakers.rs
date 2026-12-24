#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
use anyhow::{ensure, Context, Result};
use meetclerk_transcribe::{open, RATE, SOURCES};
use serde_json::json;
use sherpa_onnx::{OfflineSpeakerDiarization, OfflineSpeakerDiarizationConfig};
use std::path::Path;

fn main() -> Result<()> {
    let mut args = std::env::args_os().skip(1);
    let path = args.next().context("missing recording")?;
    let wav = Path::new(&path);
    let segmentation = args.next().context("missing segmentation model")?;
    let embedding = args.next().context("missing embedding model")?;
    let mut config = OfflineSpeakerDiarizationConfig::default();
    config.segmentation.pyannote.model = Some(
        segmentation
            .into_string()
            .map_err(|_| anyhow::anyhow!("Invalid model path"))?,
    );
    config.embedding.model = Some(
        embedding
            .into_string()
            .map_err(|_| anyhow::anyhow!("Invalid model path"))?,
    );
    config.segmentation.num_threads = 2;
    config.embedding.num_threads = 2;
    let engine =
        OfflineSpeakerDiarization::create(&config).context("Cannot load speaker models")?;
    ensure!(
        engine.sample_rate() == RATE as i32,
        "Unexpected speaker model sample rate"
    );
    let channels = open(wav)?.spec().channels as usize;
    let mut turns = Vec::new();
    // Never cluster across devices. A microphone may also be shared in a meeting room.
    for (channel, source) in SOURCES.iter().enumerate().take(channels) {
        let mut reader = open(wav)?;
        let pcm = reader
            .samples::<i16>()
            .skip(channel)
            .step_by(channels)
            .map(|s| s.map(|x| x as f32 / 32768.))
            .collect::<Result<Vec<_>, _>>()?;
        if pcm.len() < RATE || pcm.iter().all(|&x| x == 0.) {
            continue;
        }
        let result = engine.process(&pcm).context("Speaker detection failed")?;
        if result.num_speakers() < 2 && channels == 2 && channel == 0 {
            continue;
        }
        for turn in result.sort_by_start_time() {
            turns.push(json!({"source":if channels==1 {""} else {source}, "start":turn.start,"end":turn.end,"cluster":turn.speaker}));
        }
    }
    serde_json::to_writer(std::io::stdout(), &turns)?;
    Ok(())
}
