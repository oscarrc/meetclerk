use crate::models::Models;
use anyhow::{ensure, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::HashMap, path::Path, process::Command};

#[derive(Deserialize)]
struct Turn {
    source: String,
    cluster: i32,
    start: f64,
    end: f64,
}

pub fn refine(models: &Models, worker: &Path, wav: &Path, segments: &mut Vec<Value>) -> Result<()> {
    let output = Command::new(worker.with_file_name(format!(
        "meetclerk-speakers{}",
        std::env::consts::EXE_SUFFIX
    )))
    .arg(wav)
    .arg(models.file_by_id("speaker-turns", "speaker")?)
    .arg(models.file_by_id("speaker-voices", "speaker")?)
    .output()?;
    ensure!(output.status.success(), "Speaker detection stopped");
    let turns: Vec<Turn> = serde_json::from_slice(&output.stdout)?;
    assign(segments, turns);
    Ok(())
}

fn assign(segments: &mut Vec<Value>, mut turns: Vec<Turn>) {
    turns.sort_by(|a, b| a.start.total_cmp(&b.start));
    let mut names = HashMap::new();
    let mut result = Vec::new();
    let mut first = 0;
    for line in segments.drain(..) {
        let start = line["start"].as_f64().unwrap_or_default();
        let end = line["end"].as_f64().unwrap_or_default();
        let text = line["text"].as_str().unwrap_or_default();
        let source = line["speaker"].as_str().unwrap_or_default();
        while first < turns.len() && turns[first].end <= start {
            first += 1;
        }
        let mut active = turns[first..]
            .iter()
            .take_while(|t| t.start < end)
            .filter(|t| t.source == source && t.end > start);
        let Some(mut current) = active.next() else {
            result.push(line);
            continue;
        };
        let mut from = start;
        let mut byte = 0;
        let mut push = |turn: &Turn, to: f64, until: usize| {
            let number = names.len() + 1;
            let name = names
                .entry((turn.source.clone(), turn.cluster))
                .or_insert_with(|| format!("Speaker {number}"));
            result.push(
                json!({"speaker":name,"start":from,"end":to,"text":text[byte..until].trim()}),
            );
            from = to;
            byte = until;
        };
        // Map a change of voice to the nearest actual word break, never cut a UTF-8 character.
        let mut last_time = start;
        let mut last_byte = 0;
        for next in active {
            // A shorter, simultaneous voice gives us no reliable change of speaker.
            if next.end <= current.end {
                continue;
            }
            if current.cluster != next.cluster {
                let boundary = (current.end + next.start) / 2.;
                let cut = line["words"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|word| Some((word[0].as_u64()? as usize, word[1].as_f64()?)))
                    .filter(|&(i, t)| {
                        i > last_byte
                            && i < text.len()
                            && text.is_char_boundary(i)
                            && t > last_time
                            && t < end
                            && (t - boundary).abs() <= 0.8
                    })
                    .min_by(|a, b| (a.1 - boundary).abs().total_cmp(&(b.1 - boundary).abs()));
                if let Some((i, t)) = cut {
                    push(current, t, i);
                    last_byte = i;
                    last_time = t;
                } else if current.end.min(end) - current.start.max(last_time)
                    >= next.end.min(end) - next.start.max(last_time)
                {
                    continue;
                }
            }
            current = next;
        }
        push(current, end, text.len());
    }
    result.sort_by(|a, b| {
        a["start"]
            .as_f64()
            .partial_cmp(&b["start"].as_f64())
            .unwrap()
    });
    *segments = result;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_at_a_word_change_and_keeps_simultaneous_sources_distinct() {
        let mut segments = vec![
            json!({"speaker":"Others","start":0,"end":4,"text":"Sí claro","words":[[2,1.9],[3,2.1]]}),
            json!({"speaker":"You","start":1,"end":2,"text":"Yes"}),
            json!({"speaker":"Others","start":5,"end":6,"text":"Hello"}),
        ];
        let turn = |start, end, cluster| Turn {
            start,
            end,
            cluster,
            source: "Others".into(),
        };
        assign(
            &mut segments,
            vec![turn(0., 2., 7), turn(2., 4., 8), turn(5., 6., 7)],
        );
        assert_eq!(segments.len(), 4);
        assert_eq!(segments[0]["text"], "Sí");
        assert_eq!(segments[1]["speaker"], "You");
        assert_eq!(segments[2]["text"], "claro");
        assert_eq!(segments[2]["start"], segments[0]["end"]);
        assert_eq!(segments[0]["speaker"], segments[3]["speaker"]);
        assert_ne!(segments[0]["speaker"], segments[2]["speaker"]);
    }
}
