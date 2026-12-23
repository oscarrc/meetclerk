use super::{resample::Mono, Message, INPUTS};
use anyhow::{bail, Context, Result};
use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    Device, FromSample, Sample, SampleFormat, SizedSample, Stream, StreamConfig,
};
use std::{sync::mpsc::SyncSender, time::Duration};

pub struct Sources {
    _streams: [Stream; 2],
}

impl Sources {
    pub fn start(tx: &SyncSender<Message>) -> Result<Self> {
        let host = cpal::default_host();
        let mic = host
            .default_input_device()
            .context("No microphone found.")?;
        let output = host
            .default_output_device()
            .context("No playback device found.")?;
        // CPAL 0.18 uses a WASAPI loopback stream or a Core Audio tap when an
        // output device is opened for input.
        let open = |device: &Device, index: usize| -> Result<Stream> {
            let cfg = if index == 0 {
                device.default_input_config()?
            } else {
                device.default_output_config()?
            };
            match cfg.sample_format() {
                SampleFormat::F32 => stream::<f32>(device, cfg.into(), index, tx),
                SampleFormat::I16 => stream::<i16>(device, cfg.into(), index, tx),
                SampleFormat::I32 => stream::<i32>(device, cfg.into(), index, tx),
                other => bail!("Unsupported audio format: {other}"),
            }
        };
        let streams = [
            open(&mic, 0).context("Unable to capture microphone")?,
            open(&output, 1).context("Unable to capture system audio")?,
        ];
        for source in &streams {
            source.play()?;
        }
        Ok(Self { _streams: streams })
    }
}

fn stream<T>(
    device: &Device,
    config: StreamConfig,
    index: usize,
    tx: &SyncSender<Message>,
) -> Result<Stream>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let mut mono = Mono::new(config.sample_rate);
    let channels = config.channels as usize;
    let audio = tx.clone();
    let errors = tx.clone();
    let mut overrun = false;
    Ok(device.build_input_stream(
        config,
        move |data: &[T], _| {
            let frames = data.chunks_exact(channels).map(|frame| {
                frame.iter().map(|&v| f32::from_sample(v)).sum::<f32>() / channels as f32
            });
            let samples = mono.convert(frames);
            // Never make a device callback wait on disk I/O.
            if overrun {
                overrun = audio
                    .try_send(Message::Warning(format!(
                        "{} dropped samples. Check disk activity.",
                        INPUTS[index]
                    )))
                    .is_err();
            }
            if audio.try_send(Message::Samples(index, samples)).is_err() {
                overrun = true;
            }
        },
        move |error| {
            let _ = errors.try_send(Message::Warning(format!(
                "{} disconnected. {error}",
                INPUTS[index]
            )));
        },
        Some(Duration::from_secs(5)),
    )?)
}
