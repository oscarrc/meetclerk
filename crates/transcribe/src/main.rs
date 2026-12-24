#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
use anyhow::{ensure, Context, Result};
use meetclerk_transcribe::{open, RATE, SOURCES};
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::path::Path;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

fn main() -> Result<()> {
    let mut args = std::env::args_os().skip(1);
    let model = args.next().context("missing model")?;
    let path = args.next().context("missing recording")?;
    let wav = Path::new(&path);
    let language = args.next().context("missing language")?;
    let mut params = WhisperContextParameters::default();
    params.use_gpu(false);
    let context = WhisperContext::new_with_params(Path::new(&model), params)?;
    let mode = args.next().unwrap_or_default();
    if mode == "--live" {
        // One request at a time. Reopening reads the recorder's latest complete WAV checkpoint.
        let mut offset = 0;
        for request in std::io::stdin().lock().lines() {
            request?;
            let mut reader = open(wav)?;
            let channels = reader.spec().channels as usize;
            ensure!(
                reader.duration().saturating_sub(offset) < 30 * RATE as u32,
                "Falling behind"
            );
            reader.seek(offset)?;
            let raw = reader.samples::<i16>().collect::<Result<Vec<_>, _>>()?;
            let cut = boundary(&raw, channels);
            let frames = cut.unwrap_or(raw.len() / channels);
            let segments = transcribe(
                &context,
                language.to_str(),
                &raw[..frames * channels],
                channels,
                offset,
            )?;
            if cut.is_some() {
                offset += frames as u32;
            }
            let mut out = std::io::stdout().lock();
            writeln!(out, "{}", json!({"through":offset,"segments":segments}))?;
            out.flush()?;
        }
        return Ok(());
    }

    let mut offset = mode
        .to_str()
        .filter(|s| !s.is_empty())
        .map(str::parse::<u32>)
        .transpose()?
        .unwrap_or(0);
    let mut reader = open(wav)?;
    let channels = reader.spec().channels as usize;
    ensure!(offset <= reader.duration(), "Invalid transcript offset");
    reader.seek(offset)?;
    let mut samples = reader.samples::<i16>();
    let mut segments = Vec::new();
    loop {
        let raw = samples
            .by_ref()
            .take(300 * RATE * channels)
            .collect::<Result<Vec<_>, _>>()?;
        if raw.is_empty() {
            break;
        }
        segments.extend(transcribe(
            &context,
            language.to_str(),
            &raw,
            channels,
            offset,
        )?);
        offset += (raw.len() / channels) as u32;
    }
    serde_json::to_writer(std::io::stdout(), &segments)?;
    Ok(())
}

// Keep revising the same window until a pause on both channels. In continuous
// speech use the quietest 200 ms after eight seconds to bound the work.
fn boundary(raw: &[i16], channels: usize) -> Option<usize> {
    let frames = raw.len() / channels;
    let block = RATE / 5;
    let (index, energy) = raw
        .chunks_exact(block * channels)
        .enumerate()
        .skip(8 * RATE / block)
        .map(|(i, part)| (i, part.iter().map(|&s| i64::from(s).pow(2)).sum::<i64>()))
        .min_by_key(|&(_, energy)| energy)?;
    (energy < 64 * 64 * (block * channels) as i64 || frames >= 16 * RATE)
        .then_some(index * block + block / 2)
}

// Treat a long pause on one channel as a separate reply. Otherwise Whisper
// can timestamp both replies before the question on the opposite channel.
fn utterances(pcm: &[f32]) -> Vec<std::ops::Range<usize>> {
    let block = RATE / 50;
    let mut ranges: Vec<std::ops::Range<usize>> = Vec::new();
    for (i, part) in pcm.chunks(block).enumerate() {
        if part.iter().map(|x| x * x).sum::<f32>() <= part.len() as f32 * 0.000001 {
            continue;
        }
        let start = i * block;
        let end = pcm.len().min(start + block + RATE / 5);
        if let Some(last) = ranges.last_mut().filter(|last| start <= last.end + RATE) {
            last.end = end;
        } else {
            ranges.push(start.saturating_sub(RATE / 10)..end);
        }
    }
    ranges
}

fn transcribe(
    context: &WhisperContext,
    language: Option<&str>,
    raw: &[i16],
    channels: usize,
    offset: u32,
) -> Result<Vec<Value>> {
    let mut segments = Vec::new();
    for (channel, source) in SOURCES.iter().enumerate().take(channels) {
        let pcm: Vec<f32> = raw
            .chunks_exact(channels)
            .map(|f| f[channel] as f32 / 32768.)
            .collect();
        let ranges = utterances(&pcm);
        if ranges.is_empty() {
            continue;
        }
        let mut state = context.create_state()?;
        for range in ranges {
            let frames = range.len();
            let base = (offset as usize + range.start) as f64 / RATE as f64;
            let mut clip = std::borrow::Cow::Borrowed(&pcm[range]);
            if frames < RATE {
                clip.to_mut().resize(RATE, 0.);
            }
            let mut p = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
            p.set_language(language);
            p.set_n_threads(4);
            p.set_print_progress(false);
            p.set_print_realtime(false);
            p.set_print_timestamps(false);
            p.set_token_timestamps(true);
            p.set_split_on_word(true);
            p.set_max_len(80);
            state.full(p, &clip)?;
            for seg in state.as_iter() {
                let first = seg.start_timestamp().max(0) as usize * (RATE / 100);
                let last = (seg.end_timestamp().max(0) as usize * (RATE / 100)).min(frames);
                let text = seg.to_string();
                if first >= last || text.trim().is_empty() {
                    continue;
                }
                // Whisper can include the pause between two replies in the second line.
                let ranges = utterances(&clip[first..last]);
                let (Some(begin), Some(finish)) = (ranges.first(), ranges.last()) else {
                    continue;
                };
                let start = (first + begin.start) as f64 / RATE as f64;
                let end = (first + finish.end) as f64 / RATE as f64;
                let mut line = json!({"start":base+start,"end":base+end,"text":text.trim()});
                if channels == 2 {
                    line["speaker"] = json!(source);
                }
                // Retain word boundaries only until speaker assignment, never in the library.
                let mut words = Vec::new();
                let mut bytes: usize = 0;
                for i in 0..seg.n_tokens() {
                    let token = seg.get_token(i).context("missing token")?;
                    let data = token.token_data();
                    if token.token_id() >= context.token_eot() {
                        continue;
                    }
                    let piece = token.to_bytes()?;
                    if bytes > 0 && piece.first() == Some(&b' ') && data.t0 > 0 {
                        words.push((
                            bytes.saturating_sub(text.len() - text.trim_start().len()),
                            base + data.t0 as f64 / 100.,
                        ));
                    }
                    bytes += piece.len();
                }
                if !words.is_empty() {
                    line["words"] = json!(words);
                }
                segments.push(line);
            }
        }
    }
    segments.sort_by(|a, b| {
        a["start"]
            .as_f64()
            .partial_cmp(&b["start"].as_f64())
            .unwrap()
    });
    Ok(segments)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn speech_keeps_its_offset_when_one_side_starts_late() {
        let mut pcm = vec![0.; RATE * 6];
        assert!(utterances(&pcm).is_empty());
        pcm[RATE * 4..RATE * 5].fill(0.1);
        pcm[..RATE].fill(0.1);
        assert_eq!(
            utterances(&pcm),
            [
                0..RATE + RATE / 5,
                RATE * 4 - RATE / 10..RATE * 5 + RATE / 5
            ]
        );
    }

    #[test]
    fn only_finalize_after_a_shared_pause_or_a_bounded_window() {
        let mut raw = vec![300; RATE * 2 * 16];
        assert_eq!(boundary(&raw[..6 * RATE * 2], 2), None);
        for sample in raw[9 * RATE * 2..10 * RATE * 2].iter_mut().step_by(2) {
            *sample = 0;
        }
        assert_eq!(boundary(&raw[..12 * RATE * 2], 2), None);
        assert!(boundary(&raw, 2).is_some());
        raw[9 * RATE * 2..10 * RATE * 2].fill(0);
        let cut = boundary(&raw[..12 * RATE * 2], 2).unwrap();
        assert!((9 * RATE..10 * RATE).contains(&cut));
    }
}
