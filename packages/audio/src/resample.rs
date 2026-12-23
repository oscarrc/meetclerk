use super::RATE;

/// Weight partial input frames at output boundaries. Integer timing keeps 44.1 kHz
/// and 48 kHz devices on the same timeline regardless of callback lengths.
pub struct Mono {
    rate: u32,
    elapsed: u32,
    sum: f32,
}

impl Mono {
    pub fn new(rate: u32) -> Self {
        Self {
            rate,
            elapsed: 0,
            sum: 0.0,
        }
    }

    pub fn convert(&mut self, frames: impl Iterator<Item = f32>) -> Vec<i16> {
        let mut output =
            Vec::with_capacity(frames.size_hint().0 * RATE as usize / self.rate as usize + 1);
        for sample in frames {
            let mut left = RATE;
            while left > 0 {
                let part = left.min(self.rate - self.elapsed);
                self.sum += sample * part as f32;
                self.elapsed += part;
                left -= part;
                if self.elapsed == self.rate {
                    output.push((self.sum / self.rate as f32 * 32768.).round() as i16);
                    self.sum = 0.0;
                    self.elapsed = 0;
                }
            }
        }
        output
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn converts_independent_devices_without_losing_partial_frames() {
        for rate in [8000, 44100, 48000, 96000] {
            let mut mono = Mono::new(rate);
            let frames = vec![-0.5; rate as usize];
            let pcm: Vec<_> = frames
                .chunks(127)
                .flat_map(|chunk| mono.convert(chunk.iter().copied()))
                .collect();
            assert_eq!(pcm, vec![-16384; RATE as usize]);
        }
    }
}
