use regex::Regex;
use serde_json::Value;
use std::{collections::HashSet, sync::LazyLock};

// A transcript may contain many thousands of sentences. Compile each rule only once.
macro_rules! rule {
    ($pattern:literal) => {{
        static PATTERN: LazyLock<Regex> = LazyLock::new(|| Regex::new($pattern).unwrap());
        &*PATTERN
    }};
}

fn clean(text: &str) -> String {
    rule!(r"\[\d+:\d\d(?::\d\d)?\]")
        .replace_all(text, "")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn sentences(text: &str) -> impl Iterator<Item = &str> {
    let mut from = 0;
    rule!(r#"[.!?。！？]+["”’)]*\s+"#)
        .find_iter(text)
        .map(|m| m.end())
        .chain(std::iter::once(text.len()))
        .map(move |end| {
            let sentence = text[from..end].trim();
            from = end;
            sentence
        })
        .filter(|s| !s.is_empty())
}

fn plain_intro(markdown: &str) -> String {
    for line in markdown.lines().map(str::trim) {
        if rule!(r"(?i)^(?:#|\||```|(?:AI overview|Highlights|Decisions|Open questions|Action items|Key points):?$)").is_match(line) {
            continue;
        }
        let line = rule!(r"^(?:[-•*>]+|\d+\.)\s+").replace(line, "");
        let line = rule!(r"\[([^\]]+)\]\([^)]+\)").replace_all(&line, "$1");
        let text = clean(&line.replace("**", "").replace('`', ""));
        if let Some(first) = sentences(&text).next() {
            return first.to_owned();
        };
    }
    String::new()
}

pub fn excerpt(meeting: &Value) -> String {
    [
        &meeting["summary"],
        &meeting["notes"],
        &meeting["segments"][0]["text"],
    ]
    .into_iter()
    .filter_map(Value::as_str)
    .map(plain_intro)
    .find(|s| !s.is_empty())
    .unwrap_or_default()
}

#[derive(Default)]
struct Evidence<'a> {
    points: Vec<&'a str>,
    decisions: Vec<&'a str>,
    tasks: Vec<&'a str>,
    questions: Vec<&'a str>,
}

fn classify(transcript: &str) -> Evidence<'_> {
    let mut groups = Evidence::default();
    let mut seen = HashSet::new();
    for text in sentences(transcript).filter(|s| seen.insert(*s)) {
        let group = if text.contains(['?', '¿', '？']) {
            &mut groups.questions
        } else if rule!(r"(?i)\b(not|never|no|nunca|jamás)\b|n['’]t\b").is_match(text) {
            &mut groups.points
        } else if rule!(r"(?i)\b(decided|approved|agreed|settled on|confirmed|decidimos|acordamos|aprobamos|confirmamos|se decidió|se acordó|se aprobó)\b").is_match(text) {
            &mut groups.decisions
        } else if rule!(r"(?i)\b(will|needs? to|action item|to-do|assigned|tenemos que|voy a|deberíamos|tiene que|va a|debe|tarea pendiente)\b|\btodo:|['’]ll\b").is_match(text) {
            &mut groups.tasks
        } else {
            &mut groups.points
        };
        group.push(text);
    }
    groups
}

fn task_row(text: &str) -> String {
    let mut task = text;
    let mut owner = "—";
    let mut due = "—";
    if let Some(assign) = rule!(r"^([\p{Lu}][\p{L}'’-]*(?: [\p{Lu}][\p{L}'’-]*)?) (?:will|needs to|tiene que|va a|debe) (.+)$").captures(text) {
        let name = assign.get(1).unwrap().as_str();
        if !rule!(r"(?i)^(I|We|They|You|He|She|It|This|That|There|Él|Ella|Usted|Se)$").is_match(name) {
            owner = name;
            task = assign.get(2).unwrap().as_str();
        }
    }
    if let Some(date) = rule!(r"(?i) (?:by|para) ((?:next |el )?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|today|tonight|mañana|hoy|lunes|martes|miércoles|jueves|viernes|sábado|domingo|\d{4}-\d{2}-\d{2}))[.!]?$").captures(task) {
        due = date.get(1).unwrap().as_str();
        task = &task[..date.get(0).unwrap().start()];
    }
    let mut letters = task.trim_end_matches('.').chars();
    let first = letters
        .next()
        .map(|c| c.to_uppercase().collect::<String>())
        .unwrap_or_default();
    let title = format!("{first}{}", letters.as_str()).replace('|', "\\|");
    format!("| {title} | {owner} | {due} |")
}

fn bullets(sections: &mut Vec<String>, title: &str, items: &[&str]) {
    if !items.is_empty() {
        sections.push(format!("### {title}\n\n- {}", items.join("\n- ")));
    }
}

pub fn format(segments: &[Value], generated: &str) -> String {
    // Whisper may split a single sentence across multiple segments.
    let transcript = clean(
        &segments
            .iter()
            .filter_map(|s| s["text"].as_str())
            .collect::<Vec<_>>()
            .join(" "),
    );
    if transcript.is_empty() {
        return "No speech detected.".into();
    }
    let groups = classify(&transcript);

    // Only the overview and key points come from the model. Decisions, assignments
    // and questions must have direct evidence in the transcript.
    let mut lead = String::new();
    let mut points = Vec::new();
    let mut seen = HashSet::new();
    for line in generated.lines().map(str::trim) {
        if line.is_empty() || line.starts_with(['#', '|']) || line.starts_with("```") {
            continue;
        }
        let bullet = rule!(r"^(?:[-*•]|\d+\.)\s+");
        if !bullet.is_match(line) && lead.is_empty() && points.is_empty() {
            lead = plain_intro(line);
            continue;
        }
        let point = clean(&bullet.replace(line, ""));
        if !point.is_empty() && point != lead && seen.insert(point.clone()) {
            points.push(point);
        }
    }
    let intro = if !lead.is_empty() && lead.split_whitespace().count() <= 24 {
        lead.as_str()
    } else {
        groups
            .decisions
            .first()
            .or(groups.points.first())
            .or(groups.tasks.first())
            .or(groups.questions.first())
            .copied()
            .unwrap_or_default()
    };
    let mut sections = vec![intro.to_owned()];
    let topics: Vec<&str> = if points.is_empty() {
        groups
            .points
            .into_iter()
            .filter(|p| *p != intro)
            .take(8)
            .collect()
    } else {
        points.iter().map(String::as_str).collect()
    };
    bullets(&mut sections, "Key points", &topics);
    bullets(&mut sections, "Decisions", &groups.decisions);
    if !groups.tasks.is_empty() {
        let rows = groups
            .tasks
            .into_iter()
            .map(task_row)
            .collect::<Vec<_>>()
            .join("\n");
        sections.push(format!(
            "### Action items\n\n| Task | Owner | Due |\n| --- | --- | --- |\n{rows}"
        ));
    }
    bullets(&mut sections, "Open questions", &groups.questions);
    sections.join("\n\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_only_supported_actions_and_removes_timecodes() {
        let input = [
            json!({"text":"[0:34] Maya will compress the"}),
            json!({"text":"images by Tuesday. Alex will test the build. We agreed on Thursday. How much is it? We did not approve the budget."}),
        ];
        let report = format(&input, "The launch moved to Thursday. More details.\n### Key points\n- **Slow uploads** delayed signup.\n- **Slow uploads** delayed signup.");
        assert_eq!(
            excerpt(&json!({"summary":report})),
            "The launch moved to Thursday."
        );
        assert!(report.contains("### Decisions\n\n- We agreed on Thursday."));
        assert!(report.contains("### Open questions\n\n- How much is it?"));
        assert!(report.contains("| Compress the images | Maya | Tuesday |"));
        assert!(report.contains("| Test the build | Alex | — |"));
        assert_eq!(report.matches("**Slow uploads**").count(), 1);
        assert!(!report.contains("[0:34]"));
        assert!(!report.contains("budget"));
    }

    #[test]
    fn spanish_tasks_and_questions_survive_fallback() {
        let report = format(
            &[
                json!({"text":"Acordamos el precio. Álex debe preparar A | B para el miércoles. ¿Cuánto cuesta? No acordamos el plazo. No voy a llamar. Todo está listo."}),
            ],
            "",
        );
        assert!(report.contains("| Preparar A \\| B | Álex | el miércoles |"));
        assert!(report.contains("### Decisions\n\n- Acordamos el precio.\n\n"));
        assert!(report.contains("### Open questions\n\n- ¿Cuánto cuesta?"));
        assert!(!report.contains("| No voy"));
        assert!(!report.contains("| Todo está listo"));
        assert_eq!(format(&[], ""), "No speech detected.");
    }

    #[test]
    fn excerpts_fall_back_to_notes_then_transcript() {
        let meeting =
            json!({"summary":"### Highlights\n\n- [0:44] **Slow uploads** delayed signup. More."});
        assert_eq!(excerpt(&meeting), "Slow uploads delayed signup.");
        assert_eq!(
            excerpt(
                &json!({"summary":"### Header", "notes":"[Online](https://example.test) now."})
            ),
            "Online now."
        );
        assert_eq!(
            excerpt(&json!({"segments":[{"text":"First. Second."}]})),
            "First."
        );
    }
}
