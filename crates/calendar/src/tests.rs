use super::*;
use chrono::Timelike;

fn ical(events: &[&str]) -> String {
    let mut result = "BEGIN:VCALENDAR\nVERSION:2.0\n".to_string();
    for event in events {
        result.push_str(&format!("BEGIN:VEVENT\n{event}\nEND:VEVENT\n"));
    }
    result.push_str("END:VCALENDAR\n");
    result.replace('\n', "\r\n")
}

#[test]
fn dst_and_exceptions_preserve_occurrence_identity() -> Result<()> {
    let window = Window {
        from: "2026-03-01T00:00:00Z".parse()?,
        to: "2026-04-15T00:00:00Z".parse()?,
    };
    let series = "UID:sync
DTSTART;TZID=Europe/Madrid:20260328T100000
DTEND;TZID=Europe/Madrid:20260328T110000
RRULE:FREQ=DAILY;COUNT=5
EXDATE;TZID=Europe/Madrid:20260401T100000
ATTENDEE;CN=Sam:mailto:s@example.org
ATTENDEE:mailto:p@example.org
CLASS:PRIVATE
SUMMARY:Sync";
    let first = ics::parse(&ical(&[series]), window)?;
    let hours: Vec<_> = first
        .iter()
        .map(|e| {
            DateTime::from_timestamp_millis(e["start"].as_i64().unwrap())
                .unwrap()
                .hour()
        })
        .collect();
    assert_eq!(hours, [9, 8, 8, 8]);
    let changed = ics::parse(&ical(&[
        series,
        "UID:sync\nRECURRENCE-ID;TZID=Europe/Madrid:20260330T100000\nSTATUS:CANCELLED",
        "UID:sync\nRECURRENCE-ID;TZID=Europe/Madrid:20260331T100000\nDTSTART:20260331T150000Z\nDURATION:PT30M\nSUMMARY:Moved",
    ]),window)?;
    assert_eq!(changed.len(), 3);
    let moved = &changed[2];
    assert_eq!(moved["key"], first[3]["key"]);
    assert_eq!(moved["title"], "Moved");
    assert_eq!(
        moved["end"].as_i64().unwrap() - moved["start"].as_i64().unwrap(),
        1_800_000
    );
    assert_eq!(moved["participants"], json!(["Sam", "p@example.org"]));
    assert_eq!(moved["private"], true);
    Ok(())
}

#[test]
fn file_refresh_works_across_versions_and_keeps_offline_events() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("demo.ics");
    fs::write(
        &path,
        ical(&["UID:demo\nDTSTART:20261223T103000Z\nSUMMARY:Office hours"]),
    )?;
    let original = json!([{"id":"legacy","name":"demo.ics","type":"file","path":path,"events":[],"temporary":false}]);
    fs::write(dir.path().join("calendars.json"), original.to_string())?;
    let cal = Calendar::open(dir.path())?;
    cal.refresh()?;
    let state = cal.list()?;
    assert_eq!(
        state["events"][0]["id"],
        "8584ede3c90b64cd0c368de8ab2edfa0de198b262d8d99afd965ed092174e4b2"
    );
    assert_eq!(state["events"][0]["title"], "Office hours");
    assert!(cal.add("file", path.to_str().unwrap()).is_err());
    fs::write(&path, "Gateway error")?;
    cal.refresh()?;
    let offline = Calendar::open(dir.path())?.list()?;
    assert!(offline["sources"][0]["error"].is_string());
    assert_eq!(offline["events"], state["events"]);
    fs::write(&path, ical(&[]))?;
    cal.refresh()?;
    assert_eq!(cal.list()?["events"], json!([]));
    cal.remove("legacy")?;
    assert_eq!(
        Calendar::open(dir.path())?.list()?,
        json!({"sources":[],"events":[]})
    );
    cal.add("file", path.to_str().unwrap())?;
    assert_eq!(cal.list()?["sources"][0]["name"], "demo.ics");
    Ok(())
}

#[test]
fn private_feeds_never_expose_credentials_or_erase_legacy_data() -> Result<()> {
    assert_eq!(
        feed_url("webcal://example.test/secret")?.as_str(),
        "https://example.test/secret"
    );
    assert!(feed_url("http://example.test/secret").is_err());
    assert!(feed_url("https://user:password@example.test").is_err());
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("calendars.json");
    let source = json!({"name":"example.test","id":"legacy","type":"webcal","encrypted":"ciphertext","events":[{"start":10,"title":"Saved"}]});
    fs::write(&path, json!([source]).to_string())?;
    let cal = Calendar::open(dir.path())?;
    cal.refresh()?;
    let mut next = cal.sources.read().clone();
    next.push(Source {
        id: "session".into(),
        kind: "webcal".into(),
        name: "web.test".into(),
        session: Some(json!("private-link")),
        error: None,
        path: None,
        encrypted: None,
        events: vec![],
    });
    cal.save(next)?;
    let list = cal.list()?;
    assert_eq!(list["sources"][1]["temporary"], true);
    assert!(!list.to_string().contains("ciphertext") && !list.to_string().contains("private-link"));
    let persisted: Value = serde_json::from_slice(&fs::read(path)?)?;
    assert_eq!(persisted.as_array().unwrap().len(), 1);
    assert_eq!(persisted[0]["encrypted"], "ciphertext");
    assert_eq!(persisted[0]["events"], source["events"]);
    Ok(())
}
