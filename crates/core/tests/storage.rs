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
