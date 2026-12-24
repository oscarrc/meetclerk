#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
use anyhow::{ensure, Context, Result};
use meetclerk_transcribe::{open, RATE, SOURCES};
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::ops::Range;
use std::path::Path;
use whisper_rs::{
    get_lang_str, FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters,
    WhisperState, WhisperVadContext, WhisperVadContextParams, WhisperVadParams,
};

struct Transcriber {
    context: WhisperContext,
    vad: Option<WhisperVadContext>,
    language: Option<String>,
}

fn main() -> Result<()> {
    let mut args = std::env::args_os().skip(1);
    let model = args.next().context("missing model")?;
    let path = args.next().context("missing recording")?;
    let wav = Path::new(&path);
    let language = args
        .next()
        .context("missing language")?
        .into_string()
        .map_err(|_| anyhow::anyhow!("Invalid language"))?;
    let mut params = WhisperContextParameters::default();
    params.use_gpu(false);
    let context = WhisperContext::new_with_params(Path::new(&model), params)?;
    let mode = args.next().unwrap_or_default();
    let mut worker = Transcriber {
        context,
        vad: args
            .next()
            .map(|path| detector(Path::new(&path)))
            .transpose()?,
        language: (language != "auto").then_some(language),
    };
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
            let segments =
                worker.transcribe(&raw[..frames * channels], channels, offset, cut.is_none())?;
            if cut.is_some() {
                offset += frames as u32;
            }
            let mut out = std::io::stdout().lock();
            writeln!(
                out,
                "{}",
                json!({"through":offset,"segments":segments,"language":worker.language})
            )?;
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
        segments.extend(worker.transcribe(&raw, channels, offset, false)?);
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

fn detector(path: &Path) -> Result<WhisperVadContext> {
    let mut params = WhisperVadContextParams::default();
    params.set_n_threads(1);
    Ok(WhisperVadContext::new(
        path.to_str().context("Invalid speech detector path")?,
        params,
    )?)
}

// Detect each side separately. Use the original samples for decoding and
// timestamps so pauses and overlapping voices stay aligned with the recording.
fn speech(vad: Option<&mut WhisperVadContext>, pcm: &[f32]) -> Result<Vec<Range<usize>>> {
    if pcm.iter().all(|&sample| sample == 0.) {
        return Ok(vec![]);
    }
    let Some(vad) = vad else {
        return Ok(audible_ranges(pcm));
    };
    let mut params = WhisperVadParams::default();
    params.set_min_speech_duration(180);
    params.set_min_silence_duration(1000);
    params.set_speech_pad(160);
    let frame = |cs: f32| ((cs * (RATE / 100) as f32) as usize).min(pcm.len());
    Ok(vad
        .segments_from_samples(params, pcm)?
        .map(|part| frame(part.start)..frame(part.end))
        .filter(|range| !range.is_empty())
        .collect())
}

// Existing Whisper installations can keep transcribing offline without Silero.
fn audible_ranges(pcm: &[f32]) -> Vec<Range<usize>> {
    let block = RATE / 50;
    let mut ranges: Vec<Range<usize>> = Vec::new();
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

struct Track {
    source: Option<&'static str>,
    pcm: Vec<f32>,
    ranges: Vec<Range<usize>>,
}

impl Transcriber {
    fn transcribe(
        &mut self,
        raw: &[i16],
        channels: usize,
        offset: u32,
        provisional: bool,
    ) -> Result<Vec<Value>> {
        let mut segments = Vec::new();
        let mut tracks = Vec::new();
        for (channel, &source) in SOURCES.iter().enumerate().take(channels) {
            let pcm: Vec<f32> = raw
                .chunks_exact(channels)
                .map(|f| f[channel] as f32 / 32768.)
                .collect();
            let ranges = speech(self.vad.as_mut(), &pcm)?;
            if !ranges.is_empty() {
                tracks.push(Track {
                    source: (channels == 2).then_some(source),
                    pcm,
                    ranges,
                });
            }
        }
        let Some(dominant) = tracks
            .iter()
            .max_by_key(|t| t.ranges.iter().map(Range::len).sum::<usize>())
        else {
            return Ok(segments);
        };
        let mut state = self.context.create_state()?;
        // Never guess independently from clipped replies on the other channel.
        let language = if let Some(lang) = self.language.as_deref() {
            lang
        } else {
            let sample: Vec<_> = dominant
                .ranges
                .iter()
                .flat_map(|r| dominant.pcm[r.clone()].iter().copied())
                .take(20 * RATE)
                .collect();
            if provisional && sample.len() < RATE {
                return Ok(segments);
            }
            state.pcm_to_mel(&sample, 4)?;
            let (id, probs) = state.lang_detect(0, 4)?;
            let confidence = probs[id as usize];
            if provisional && confidence < 0.4 {
                return Ok(segments);
            }
            let lang = get_lang_str(id).context("Unknown spoken language")?;
            if sample.len() >= 3 * RATE && confidence >= 0.65 {
                self.language = Some(lang.to_owned());
            }
            lang
        };
        for track in tracks {
            segments.extend(decode(&self.context, &mut state, track, language, offset)?);
        }
        segments.sort_by(|a, b| {
            a["start"]
                .as_f64()
                .partial_cmp(&b["start"].as_f64())
                .unwrap()
        });
        Ok(segments)
    }
}

// A short burst can contain real speech without enough information to
// identify the words. Keep even a brief "yes" when the decoder is confident.
fn reliable(frames: usize, no_speech: f32, mean_log_prob: f32) -> bool {
    let threshold = if no_speech > 0.6 {
        -0.6
    } else if frames < 2 * RATE {
        -1.0
    } else {
        -1.5
    };
    mean_log_prob >= threshold
}

fn decode(
    context: &WhisperContext,
    state: &mut WhisperState,
    track: Track,
    language: &str,
    offset: u32,
) -> Result<Vec<Value>> {
    let mut segments = Vec::new();
    for range in track.ranges {
        let frames = range.len();
        let base = (offset as usize + range.start) as f64 / RATE as f64;
        let mut clip = std::borrow::Cow::Borrowed(&track.pcm[range]);
        if frames < RATE {
            clip.to_mut().resize(RATE, 0.);
        }
        let mut p = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        p.set_language(Some(language));
        p.set_no_context(true);
        p.set_suppress_nst(true);
        p.set_temperature_inc(0.);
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
            let start = first as f64 / RATE as f64;
            let end = last as f64 / RATE as f64;
            let mut line = json!({"start":base+start,"end":base+end,"text":text.trim()});
            if let Some(source) = track.source {
                line["speaker"] = json!(source);
            }
            // Retain word boundaries only until speaker assignment, never in the library.
            let mut words = Vec::new();
            let mut bytes: usize = 0;
            let mut log_prob = 0.;
            let mut tokens = 0;
            for i in 0..seg.n_tokens() {
                let token = seg.get_token(i).context("missing token")?;
                let data = token.token_data();
                if token.token_id() >= context.token_eot() {
                    continue;
                }
                log_prob += token.token_probability().ln();
                tokens += 1;
                let piece = token.to_bytes()?;
                if bytes > 0 && piece.first() == Some(&b' ') && data.t0 > 0 {
                    words.push((
                        bytes.saturating_sub(text.len() - text.trim_start().len()),
                        base + data.t0 as f64 / 100.,
                    ));
                }
                bytes += piece.len();
            }
            if tokens == 0
                || !reliable(
                    frames,
                    seg.no_speech_probability(),
                    log_prob / tokens as f32,
                )
            {
                continue;
            }
            if !words.is_empty() {
                line["words"] = json!(words);
            }
            segments.push(line);
        }
    }

    Ok(segments)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_replies_need_better_evidence_than_continuous_speech() {
        assert!(reliable(RATE / 2, 0.1, -0.4));
        assert!(!reliable(RATE / 2, 0.1, -1.1));
        assert!(reliable(4 * RATE, 0.1, -1.1));
        assert!(!reliable(4 * RATE, 0.9, -0.8));
        assert!(!reliable(4 * RATE, 0.1, -1.6));
    }

    #[test]
    fn offline_transcription_skips_silence_and_preserves_offsets_without_a_detector() {
        let mut pcm = vec![0.; RATE * 5];
        assert!(speech(None, &pcm).unwrap().is_empty());
        pcm[RATE..2 * RATE].fill(0.1);
        pcm[4 * RATE..].fill(0.1);
        let ranges = speech(None, &pcm).unwrap();
        assert_eq!(
            ranges,
            [
                RATE - RATE / 10..2 * RATE + RATE / 5,
                4 * RATE - RATE / 10..5 * RATE
            ]
        );
    }

    #[test]
    #[ignore = "set MEETCLERK_TEST_MODELS to a directory with Silero VAD"]
    fn silence_and_background_noise_are_not_speech() {
        let mut vad = detector(
            &Path::new(&std::env::var_os("MEETCLERK_TEST_MODELS").unwrap())
                .join("ggml-silero-v6.2.0.bin"),
        )
        .unwrap();
        assert!(speech(Some(&mut vad), &vec![0.; RATE]).unwrap().is_empty());
        let mut seed = 41_u32;
        let mut noise: Vec<_> = (0..3 * RATE)
            .map(|_| {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                (seed as i32 as f32 / i32::MAX as f32) * 0.02
            })
            .collect();
        noise[RATE] = 0.9;
        assert!(speech(Some(&mut vad), &noise).unwrap().is_empty());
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
