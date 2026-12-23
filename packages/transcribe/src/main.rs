#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
use anyhow::{ensure, Context, Result};
use serde_json::json;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

fn main() -> Result<()> {
    let mut args = std::env::args_os().skip(1);
    let model = args.next().context("missing model")?;
    let mut reader = hound::WavReader::open(args.next().context("missing recording")?)?;
    let language = args.next().context("missing language")?;
    let spec = reader.spec();
    ensure!(
        spec.sample_rate == 16000 && spec.bits_per_sample == 16 && (1..=2).contains(&spec.channels),
        "Expected 16 kHz PCM"
    );
    let mut params = WhisperContextParameters::default();
    params.use_gpu(false);
    let context = WhisperContext::new_with_params(std::path::Path::new(&model), params)?;
    let mut segments = Vec::new();
    let mut samples = reader.samples::<i16>();
    let channels = spec.channels as usize;
    let mut offset = 0.;
    loop {
        let raw = samples
            .by_ref()
            .take(300 * 16000 * channels)
            .collect::<Result<Vec<_>, _>>()?;
        if raw.is_empty() {
            break;
        }
        let pcm: Vec<f32> = raw
            .chunks_exact(channels)
            .map(|frame| frame.iter().map(|&x| x as f32).sum::<f32>() / (32768. * channels as f32))
            .collect();
        let duration = pcm.len() as f64 / 16000.;
        if pcm.iter().any(|&v| v != 0.) {
            let mut state = context.create_state()?;
            let mut p = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
            p.set_language(language.to_str());
            p.set_n_threads(4);
            p.set_print_progress(false);
            p.set_print_realtime(false);
            p.set_print_timestamps(false);
            p.set_token_timestamps(true);
            p.set_max_len(80);
            state.full(p, &pcm)?;
            for seg in state.as_iter() {
                let start = (seg.start_timestamp() as f64 / 100.).max(0.);
                let end = (seg.end_timestamp() as f64 / 100.).min(duration);
                let text = seg.to_string();
                if start < end && !text.trim().is_empty() {
                    segments
                        .push(json!({"start":offset+start,"end":offset+end,"text":text.trim()}));
                }
            }
        }
        offset += duration;
    }
    serde_json::to_writer(std::io::stdout(), &segments)?;
    Ok(())
}
