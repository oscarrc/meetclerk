use anyhow::{bail, Context, Result};
use rodio::{Decoder, DeviceSinkBuilder, MixerDeviceSink, Player, Source};
use serde_json::{json, Value};
use std::{fs::File, path::Path, time::Duration};

struct Track {
    id: String,
    player: Player,
    duration: Duration,
    // Dropping the output sink closes the native stream.
    _output: MixerDeviceSink,
}

impl Track {
    fn open(id: &str, path: &Path) -> Result<Self> {
        let source = Decoder::try_from(File::open(path)?)?;
        let duration = source
            .total_duration()
            .context("Missing recording duration")?;
        let mut output = DeviceSinkBuilder::open_default_sink()?;
        output.log_on_drop(false);
        let player = Player::connect_new(output.mixer());
        player.pause();
        player.append(source);
        Ok(Self {
            id: id.into(),
            player,
            duration,
            _output: output,
        })
    }

    fn state(&self) -> Value {
        let ended = self.player.empty();
        let position = if ended {
            self.duration
        } else {
            self.player.get_pos().min(self.duration)
        };
        json!({"playing": !ended && !self.player.is_paused(), "current": position.as_secs_f64()})
    }
}

#[derive(Default)]
pub struct Playback {
    active: Option<Track>,
}

impl Playback {
    pub fn stop(&mut self, id: &str) {
        if self.active.as_ref().is_some_and(|track| track.id == id) {
            self.active = None;
        }
    }

    pub fn command(
        &mut self,
        id: &str,
        path: &Path,
        command: &str,
        seconds: Option<f64>,
    ) -> Result<Value> {
        if command == "stop" {
            self.stop(id);
            return Ok(Value::Null);
        }
        let target = seconds.map(Duration::try_from_secs_f64).transpose()?;
        if command == "play"
            && self
                .active
                .as_ref()
                .is_none_or(|t| t.id != id || t.player.empty())
        {
            self.active = None;
            self.active = Some(Track::open(id, path)?);
        }
        let Some(track) = self.active.as_ref().filter(|t| t.id == id) else {
            // A late pause or poll from a previous view must not affect a newer recording.
            return Ok(json!({"playing": false}));
        };
        match command {
            "play" | "seek" => {
                if let Some(position) = target {
                    if position >= track.duration && command == "seek" {
                        let end = track.duration.as_secs_f64();
                        self.active = None;
                        return Ok(json!({"playing":false, "current":end}));
                    }
                    track.player.try_seek(if position >= track.duration {
                        Duration::ZERO
                    } else {
                        position
                    })?;
                }
                if command == "play" {
                    track.player.play();
                }
            }
            "pause" => track.player.pause(),
            "status" => {}
            _ => bail!("Unknown playback command"),
        }
        let state = track.state();
        if track.player.empty() {
            self.active = None;
        }
        Ok(state)
    }
}
