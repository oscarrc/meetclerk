use super::{Message, INPUTS, RATE};
use anyhow::{anyhow, Context, Result};
use std::{
    env,
    io::Read,
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{channel, SyncSender},
        Arc,
    },
    thread::{self, JoinHandle},
    time::Duration,
};

pub struct Sources {
    children: Vec<Child>,
    readers: Vec<JoinHandle<()>>,
    stopping: Arc<AtomicBool>,
}

impl Sources {
    pub fn start(tx: &SyncSender<Message>) -> Result<Self> {
        let devices = [
            env::var("PULSE_SOURCE").unwrap_or_else(|_| "@DEFAULT_SOURCE@".into()),
            env::var("PULSE_SINK")
                .map(|sink| format!("{sink}.monitor"))
                .unwrap_or_else(|_| "@DEFAULT_MONITOR@".into()),
        ];
        let mut sources = Self {
            children: Vec::new(),
            readers: Vec::new(),
            stopping: Arc::new(AtomicBool::new(false)),
        };
        let (ready, status) = channel();
        for (index, device) in devices.into_iter().enumerate() {
            let mut child = Command::new("parec")
                .args([
                    "--raw",
                    "--format=s16le",
                    "--channels=1",
                    "--latency-msec=50",
                    "--client-name=Meetclerk",
                ])
                .arg(format!("--rate={RATE}"))
                .arg(format!("--device={device}"))
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .context(
                    "Unable to start parec. Install PulseAudio utilities to record on Linux.",
                )?;
            let stream = child.stdout.take().expect("parec stdout was piped");
            sources.children.push(child);

            let ready = ready.clone();
            let tx = tx.clone();
            let stopping = sources.stopping.clone();
            let reader = thread::Builder::new()
                .name(INPUTS[index].into())
                .spawn(move || read_pcm(stream, index, ready, tx, stopping))?;
            sources.readers.push(reader);
        }
        drop(ready);
        for _ in 0..2 {
            status
                .recv_timeout(Duration::from_secs(5))
                .context("Audio input timed out. Check your sound settings.")??;
        }
        Ok(sources)
    }
}

impl Drop for Sources {
    fn drop(&mut self) {
        self.stopping.store(true, Ordering::Release);
        for child in &mut self.children {
            let _ = child.kill();
            let _ = child.wait();
        }
        for thread in self.readers.drain(..) {
            let _ = thread.join();
        }
    }
}

fn read_pcm(
    mut stream: impl Read,
    index: usize,
    ready: std::sync::mpsc::Sender<Result<()>>,
    tx: SyncSender<Message>,
    stopping: Arc<AtomicBool>,
) {
    let mut startup = Some(ready);
    let mut bytes = [0u8; 3200];
    let mut carry = 0;
    loop {
        let n = match stream.read(&mut bytes[carry..]) {
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Ok(0) | Err(_) => break,
            Ok(n) => carry + n,
        };
        if let Some(startup) = startup.take() {
            let _ = startup.send(Ok(()));
        }
        let (frames, trailing) = bytes[..n].as_chunks::<2>();
        let samples = frames.iter().copied().map(i16::from_le_bytes).collect();
        carry = trailing.len();
        if carry != 0 {
            bytes[0] = bytes[n - 1];
        }
        if tx.send(Message::Samples(index, samples)).is_err() {
            return;
        }
    }
    let warning = format!("{} disconnected. Check your sound settings.", INPUTS[index]);
    if let Some(startup) = startup {
        let _ = startup.send(Err(anyhow!(warning)));
    } else if !stopping.load(Ordering::Acquire) {
        let _ = tx.send(Message::Warning(warning));
    }
}
