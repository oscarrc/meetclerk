use anyhow::Result;
use meetclerk_core::Library;
use serde_json::json;
use std::fs;
use tempfile::tempdir;

#[test]
fn edits_keep_the_fts_and_vector_indexes_consistent() -> Result<()> {
    let dir = tempdir()?;
    let lib = Library::open(dir.path())?;
    let meeting =
        lib.begin(json!({"title":"  Reunión  ","event":{"id":"a","participants":["Inés"]}}))?;
    let id = meeting["id"].as_str().unwrap();
    assert_eq!(lib.recorded_events()?, json!(["a"]));
    assert_eq!(lib.list("reunío Inés")?, json!([meeting]));
    assert_eq!(lib.list(" ... ")?[0]["id"], id);
    assert!(lib.draft("../invalid").is_err());
    let db = rusqlite::Connection::open(dir.path().join("library.sqlite"))?;
    db.execute("INSERT INTO embeddings VALUES(?,0,NULL,x'00')", [id])?;
    lib.update(id, json!({"title":"Proyecto","notes":"avances"}))?;
    assert_eq!(lib.list("reunión")?, json!([]));
    assert_eq!(lib.list("proy avan")?[0]["id"], id);
    let count: i64 = db.query_row("SELECT COUNT(*) FROM embeddings", [], |row| row.get(0))?;
    assert_eq!(count, 0);
    lib.discard(id)?;
    assert_eq!(lib.list("")?, json!([]));
    assert_eq!(lib.list("proy")?, json!([]));
    Ok(())
}

#[test]
fn interrupted_wav_is_repaired_and_stays_private() -> Result<()> {
    let dir = tempdir()?;
    let lib = Library::open(dir.path())?;
    let meeting = lib.begin(json!({}))?;
    let id = meeting["id"].as_str().unwrap();
    let mut wav = b"RIFF\x24\0\0\0WAVEfmt \x10\0\0\0\x01\0\x02\0\x80\x3e\0\0\0\xfa\0\0\x04\0\x10\0data\0\0\0\0".to_vec();
    assert_eq!(wav.len(), 44);
    wav.resize(64045, 0);
    fs::write(lib.draft(id)?, wav)?;
    lib.restore()?;
    let recovered = lib.get(id)?;
    assert_eq!(recovered["status"], "Interrupted");
    assert_eq!(recovered["duration"], 1.0);
    assert_eq!(recovered["pending"], true);
    assert_eq!(fs::metadata(lib.file(id)?)?.len(), 64044);
    assert!(lib.keep_text(id, json!({"segments":[]})).is_err());
    assert!(lib.file(id)?.exists());
    lib.keep_text(id, json!({"segments":[{"text":"Friday"}],"summary":"Plan"}))?;
    assert!(!lib.file(id)?.exists());
    assert_eq!(lib.list("friday")?[0]["pending"], false);
    assert!(lib.discard(id).is_err());
    Ok(())
}

#[test]
fn interrupted_saves_and_retention_keep_unsaved_audio() -> Result<()> {
    let dir = tempdir()?;
    let lib = Library::open(dir.path())?;
    lib.configure(json!({"retention":"7","language":"es"}))?;
    let m = lib.begin(json!({}))?;
    let id = m["id"].as_str().unwrap();
    lib.update(id, json!({"status":"Unsaved","start":1}))?;
    fs::write(lib.draft(id)?, b"draft")?;
    lib.restore()?;
    assert!(lib.draft(id)?.exists());
    fs::rename(lib.draft(id)?, lib.audio(id)?)?;
    lib.restore()?;
    assert_eq!(lib.get(id)?["pending"], false);
    assert!(lib.discard(id).is_err());
    lib.restore()?;
    assert!(lib.audio(id)?.exists());
    lib.update(id, json!({"status":"Ready"}))?;
    lib.restore()?;
    assert!(!lib.audio(id)?.exists());
    let m = lib.begin(json!({}))?;
    let id = m["id"].as_str().unwrap();
    lib.update(
        id,
        json!({"status":"Processing","segments":[{"text":"Confirmado"}]}),
    )?;
    drop(lib);
    let lib = Library::open(dir.path())?;
    lib.restore()?;
    assert_eq!(lib.settings()?["language"], "es");
    assert_eq!(lib.list("confirmado")?[0]["status"], "Notes only");
    Ok(())
}

#[test]
fn deleting_saved_meetings_removes_only_their_audio_text_and_search_entries() -> Result<()> {
    let dir = tempdir()?;
    let lib = Library::open(dir.path())?;
    let db = rusqlite::Connection::open(dir.path().join("library.sqlite"))?;
    let m = lib.begin(json!({"title":"Design review","event":{"id":"review","end":1}}))?;
    let id = m["id"].as_str().unwrap();
    fs::write(lib.draft(id)?, b"audio")?;
    assert!(lib.delete_meeting(id).is_err());
    assert!(lib.draft(id)?.exists());
    lib.keep_audio(id)?;
    lib.update(id, json!({"status":"Processing"}))?;
    assert!(lib.delete_meeting(id).is_err());
    assert!(lib.audio(id)?.exists());
    lib.update(
        id,
        json!({"status":"Ready","notes":"Prototype","summary":"Schedule"}),
    )?;
    db.execute("INSERT INTO embeddings VALUES(?,0,NULL,x'00')", [id])?;

    let other = lib.begin(json!({"title":"Budget"}))?;
    let other_id = other["id"].as_str().unwrap();
    fs::write(lib.draft(other_id)?, b"audio")?;
    lib.keep_text(other_id, json!({"segments":[{"text":"Forecast"}]}))?;
    lib.delete_meeting(id)?;
    assert!(!lib.audio(id)?.exists());
    assert!(lib.get(id).is_err());
    assert_eq!(lib.recorded_events()?, json!([]));
    for table in ["embeddings", "search", "meetings"] {
        let count: i64 = db.query_row(
            &format!("SELECT COUNT(*) FROM {table} WHERE id=?"),
            [id],
            |r| r.get(0),
        )?;
        assert_eq!(count, 0);
    }
    assert_eq!(lib.list("forecast")?[0]["id"], other_id);
    lib.delete_meeting(other_id)?;
    assert_eq!(Library::open(dir.path())?.list("")?, json!([]));
    Ok(())
}

#[test]
fn deleting_an_ongoing_meeting_does_not_restart_auto_recording() -> Result<()> {
    let dir = tempdir()?;
    let lib = Library::open(dir.path())?;
    let m = lib.begin(json!({"event":{"id":"ongoing","end":4102444800000_i64}}))?;
    let id = m["id"].as_str().unwrap();
    fs::write(lib.draft(id)?, b"audio")?;
    lib.keep_audio(id)?;
    lib.delete_meeting(id)?;
    let lib = Library::open(dir.path())?;
    assert_eq!(lib.list("")?, json!([]));
    assert_eq!(lib.recorded_events()?, json!(["ongoing"]));
    Ok(())
}

#[test]
fn an_audio_removal_error_keeps_the_meeting_searchable() -> Result<()> {
    let dir = tempdir()?;
    let lib = Library::open(dir.path())?;
    let meeting = lib.begin(json!({"title":"Roadmap"}))?;
    let id = meeting["id"].as_str().unwrap();
    lib.update(id, json!({"pending":false,"status":"Ready"}))?;
    fs::create_dir(lib.audio(id)?)?;
    assert!(lib.delete_meeting(id).is_err());
    assert_eq!(lib.list("roadmap")?[0]["id"], id);
    Ok(())
}
