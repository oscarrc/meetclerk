#![cfg(target_os = "linux")]
use anyhow::Result;
use meetclerk_audio::Recorder;
use std::{
    env, fs,
    io::{Seek, Write},
    process::{Child, Command, Stdio},
    sync::mpsc,
    thread::sleep,
    time::Duration,
};

struct Tone(Child);

impl Drop for Tone {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn play(sink: &str, hz: f64) -> Result<Tone> {
    let mut input = tempfile::tempfile()?;
    let data: Vec<u8> = (0..16000 * 6)
        .flat_map(|i| {
            let angle = std::f64::consts::TAU * hz * i as f64 / 16000.;
            ((12000. * angle.sin()) as i16).to_le_bytes()
        })
        .collect();
    input.write_all(&data)?;
    input.rewind()?;
    Ok(Tone(
        Command::new("pacat")
            .args([
                "-d",
                sink,
                "--playback",
                "--raw",
                "--rate=16000",
                "--channels=1",
                "--format=s16le",
                "--latency-msec=50",
            ])
            .stdin(Stdio::from(input))
            .spawn()?,
    ))
}

fn frequency(wav: &[u8], channel: usize, start: usize) -> usize {
    let mut previous = 0;
    let mut changes = 0;
    for frame in wav[44 + start * 4..][..8000 * 4].as_chunks::<4>().0 {
        let current = i16::from_le_bytes([frame[2 * channel], frame[2 * channel + 1]]);
        if current > 0 && previous <= 0 {
            changes += 1;
        }
        previous = current;
    }
    changes * 2
}

#[test]
#[ignore = "Run inside test/capture-pulse.sh with private virtual audio devices"]
fn records_both_sources_and_excludes_paused_audio() -> Result<()> {
    let root = env::var("MEETCLERK_TEST_RUNTIME")?;
    assert_eq!(
        env::var("PULSE_SERVER")?,
        format!("unix:{root}/pulse/native")
    );
    assert_eq!(env::var("PULSE_SOURCE")?, "meetclerk_mic.monitor");
    assert_eq!(env::var("PULSE_SINK")?, "meetclerk_playback");
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("draft.wav");
    let _mic = play("meetclerk_mic", 440.)?;
    let _speaker = play("meetclerk_playback", 880.)?;
    let (tx, rx) = mpsc::channel();
    let recorder = Recorder::start(&path, move |event| {
        tx.send(event).unwrap();
    })?;
    sleep(Duration::from_millis(1200));
    recorder.pause(true);
    let paused = fs::read(&path)?;
    assert!(paused.len() > 64044);
    assert_eq!(&paused[40..44], &((paused.len() - 44) as u32).to_le_bytes());
    sleep(Duration::from_millis(350));
    assert_eq!(fs::read(&path)?, paused);
    recorder.pause(false);
    sleep(Duration::from_millis(950));
    let duration = recorder.stop()?;
    let wav = fs::read(&path)?;
    assert_eq!(duration, (wav.len() - 44) as f64 / 64000.);
    assert_eq!(&wav[40..44], &((wav.len() - 44) as u32).to_le_bytes());
    assert_eq!(&wav[4..8], &((wav.len() - 8) as u32).to_le_bytes());
    let events: Vec<_> = rx.try_iter().collect();
    assert!(
        events.iter().all(|event| event.get("warning").is_none()),
        "{events:?}"
    );
    assert!(events
        .iter()
        .any(|event| (0..2).all(|ch| event["levels"][ch].as_f64().unwrap() > 0.1)));
    for start in [6400, (paused.len() - 44) / 4 + 3200] {
        assert!(frequency(&wav, 0, start).abs_diff(440) <= 4);
        assert!(frequency(&wav, 1, start).abs_diff(880) <= 4);
    }

    let interrupted = dir.path().join("interrupted.wav");
    let second = Recorder::start(&interrupted, |_| {})?;
    sleep(Duration::from_millis(200));
    drop(second);
    let data = fs::read(interrupted)?;
    assert!(data.len() > 44);
    assert_eq!(&data[40..44], &((data.len() - 44) as u32).to_le_bytes());
    Ok(())
}
