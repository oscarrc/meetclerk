use anyhow::{ensure, Result};
use serde_json::{json, Value};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};

fn filename(title: &str, format: &str) -> String {
    let name: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, ' ' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    match format {
        "summary" | "notes" => format!("{name} - {format}.md"),
        _ => format!("{name}.{format}"),
    }
}

fn document(m: &Value, format: &str) -> String {
    if matches!(format, "summary" | "notes") {
        return m[format].as_str().unwrap_or_default().to_owned();
    }
    let markdown = format == "md";
    let transcript = m["segments"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|segment| {
            let start = segment["start"].as_f64().unwrap_or_default() as u64;
            let text = segment["text"].as_str().unwrap_or_default();
            let label = segment["speakerName"]
                .as_str()
                .or_else(|| segment["speaker"].as_str())
                .map(|s| format!("{s}: "))
                .unwrap_or_default();
            format!("[{}:{:02}] {label}{text}", start / 60, start % 60)
        })
        .collect::<Vec<_>>()
        .join(if markdown { "\n\n" } else { "\n" });
    if !markdown {
        return transcript;
    }
    let title = m["title"].as_str().unwrap_or_default();
    let summary = m["summary"].as_str().unwrap_or_default();
    let notes = m["notes"].as_str().unwrap_or_default();
    format!("# {title}\n\n## Summary\n\n{summary}\n\n## Notes\n\n{notes}\n\n## Transcript\n\n{transcript}")
}

pub fn export(
    m: &Value,
    path: &Path,
    format: &str,
    choose: impl FnOnce(String) -> Result<Option<PathBuf>>,
) -> Result<()> {
    ensure!(
        m["pending"] != true && matches!(format, "md" | "summary" | "notes" | "txt" | "wav"),
        "Export unavailable."
    );
    ensure!(
        format != "wav" || m["audio"] == true,
        "Recording unavailable."
    );
    let title = m["title"].as_str().unwrap_or("Meeting");
    let Some(destination) = choose(filename(title, format))? else {
        return Ok(());
    };
    if destination.try_exists()? && path.try_exists()? {
        ensure!(
            destination.canonicalize()? != path.canonicalize()?,
            "Choose a location outside the original recording."
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            let source = path.metadata()?;
            let target = destination.metadata()?;
            ensure!(
                (source.dev(), source.ino()) != (target.dev(), target.ino()),
                "Choose a different destination."
            );
        }
    }
    if format == "wav" {
        fs::copy(path, destination)?;
    } else {
        let mut options = OpenOptions::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options
            .write(true)
            .create(true)
            .truncate(true)
            .open(destination)?;
        file.write_all(document(m, format).as_bytes())?;
    }
    Ok(())
}

pub fn waveform(path: &Path) -> Result<Value> {
    let mut file = File::open(path)?;
    sample_peaks(&mut file)
}

fn sample_peaks(file: &mut (impl Read + Seek)) -> Result<Value> {
    // All stored recordings have a 44-byte WAV header and stereo 16-bit PCM.
    const COLUMNS: u64 = 108;
    let frames = file.seek(SeekFrom::End(0))?.saturating_sub(44) / 4;
    let mut points = Vec::with_capacity(COLUMNS as usize);
    let mut buffer = [0; 16_000];
    for i in 0..COLUMNS {
        let first = frames * i / COLUMNS;
        let width = frames * (i + 1) / COLUMNS - first;
        // Bound reads to the central quarter second of each column on long calls.
        let count = width.min(4000);
        let offset = first + (width - count) / 2;
        file.seek(SeekFrom::Start(44 + offset * 4))?;
        let samples = &mut buffer[..count as usize * 4];
        file.read_exact(samples)?;
        let mut peaks = [0u16; 2];
        for frame in samples.as_chunks::<4>().0 {
            for (peak, sample) in peaks.iter_mut().zip(frame.as_chunks::<2>().0) {
                *peak = (*peak).max(i16::from_le_bytes(*sample).unsigned_abs());
            }
        }
        points.push(peaks.map(|p| (f64::from(p) / 32768.0).sqrt()));
    }
    Ok(json!(points))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn waveform_preserves_channel_order_and_negative_full_scale() {
        let mut clip = vec![0; 44 + 108 * 8];
        clip[48..50].copy_from_slice(&i16::MIN.to_le_bytes());
        *clip.last_mut().unwrap() = 32;
        let points = sample_peaks(&mut Cursor::new(clip)).unwrap();
        assert_eq!(points.as_array().unwrap().len(), 108);
        assert_eq!(points[0], json!([1.0, 0.0]));
        assert_eq!(points[54], json!([0.0, 0.0]));
        assert_eq!(points[107], json!([0.0, 0.5]));
    }

    #[test]
    fn documents_preserve_markdown_and_timestamp_boundaries() {
        let m = json!({
            "title":"Reunión", "summary":"**Plan**", "notes":"- Follow up",
            "segments":[{"start":0.5,"text":"First"},{"start":3662.9,"text":"Last"}]
        });
        assert_eq!(filename("Reunión/A", "notes"), "Reunión_A - notes.md");
        assert_eq!(document(&m, "notes"), "- Follow up");
        assert_eq!(document(&m, "summary"), "**Plan**");
        assert_eq!(document(&m, "txt"), "[0:00] First\n[61:02] Last");
        assert_eq!(document(&m,"md"),"# Reunión\n\n## Summary\n\n**Plan**\n\n## Notes\n\n- Follow up\n\n## Transcript\n\n[0:00] First\n\n[61:02] Last");
    }
}
