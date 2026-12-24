use super::*;
use std::fs;

fn seed(app: &Application) -> Result<String> {
    let lib = app.library.lock();
    let meeting = lib.begin(json!({"title":"Planning"}))?;
    let id = meeting["id"].as_str().unwrap();
    lib.update(
        id,
        json!({
            "pending":false,"status":"Ready",
            "summary":"Decidimos aplazar el lanzamiento del producto hasta septiembre.",
            "segments":[{"text":"Discuss budget","start":17.5}]
        }),
    )?;
    Ok(id.into())
}

#[test]
fn offline_search_and_meeting_lifecycle() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let app = Application::open(temp.path(), temp.path())?;
    let id = seed(&app)?;
    assert_eq!(app.search("budget")?, json!([{"id":id,"start":17.5}]));
    assert_eq!(app.search("product release delay")?, json!([]));
    assert!(app.models.embedding("multilingual")?.is_none());
    assert!(app.models.embedding("english")?.is_none());
    assert!(app.models.embedding("keyword")?.is_none());
    assert!(app.remove_model("keyword").is_err());
    app.configure(json!({"embedder":"keyword","onboarded":true}))?;
    assert_eq!(app.search("plan")?[0]["id"], id);
    assert_eq!(fs::read_dir(temp.path().join("models"))?.count(), 0);
    app.edit(
        &id,
        &json!({"notes":"Schedule review","status":"Recording"}),
    )?;
    assert_eq!(app.snapshot()?["meetings"][0]["status"], "Ready");
    app.export(&id, "notes", |name| Ok(Some(temp.path().join(name))))?;
    assert_eq!(
        fs::read_to_string(temp.path().join("Planning - notes.md"))?,
        "Schedule review"
    );
    app.delete_meeting(&id)?;
    assert_eq!(app.search("budget")?, json!([]));
    Ok(())
}

#[test]
fn missing_or_corrupt_detector_is_optional() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let models = models::Models::new(temp.path())?;
    assert!(models.speech_detector().is_none());
    let detector = models::lookup("silero")?;
    let path = temp
        .path()
        .join("models")
        .join(detector["file"].as_str().unwrap());
    fs::File::create(path)?.set_len(detector["bytes"].as_u64().unwrap())?;
    assert!(models.speech_detector().is_none());
    Ok(())
}

#[test]
#[ignore = "set MEETCLERK_TEST_MODELS to a directory with Silero VAD"]
fn import_and_remove_speech_detector() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let models = models::Models::new(temp.path())?;
    let file = models::lookup("silero")?["file"].as_str().unwrap();
    let source = PathBuf::from(std::env::var("MEETCLERK_TEST_MODELS")?).join(file);
    models.install("silero", Some(source), || {})?;
    assert_eq!(
        models.speech_detector(),
        Some(temp.path().join("models").join(file))
    );
    models.remove("silero")?;
    assert!(models.speech_detector().is_none());
    Ok(())
}

#[test]
fn bad_import_keeps_keywords_available_and_cleans_up() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let app = Application::open(temp.path(), temp.path())?;
    let id = seed(&app)?;
    let bad = temp.path().join("invalid.gguf");
    fs::File::create(&bad)?.set_len(models::lookup("english")?["bytes"].as_u64().unwrap())?;
    let err = app.install_model("english", Some(bad), || {}).unwrap_err();
    assert!(err.to_string().contains("Integrity check failed"));
    assert_eq!(fs::read_dir(temp.path().join("models"))?.count(), 0);
    assert_eq!(app.search("planning")?[0]["id"], id);
    Ok(())
}

#[test]
#[ignore = "set MEETCLERK_TEST_MODELS to a directory with both catalog GGUFs"]
fn multilingual_search_and_model_switch() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let app = Application::open(temp.path(), temp.path())?;
    let id = seed(&app)?;
    let files = PathBuf::from(std::env::var("MEETCLERK_TEST_MODELS")?);
    for (model, query) in [
        ("multilingual", "product release delay"),
        ("english", "Planning"),
    ] {
        let path = files.join(models::lookup(model)?["file"].as_str().unwrap());
        app.install_model(model, Some(path), || {})?;
        app.configure(json!({"embedder":model}))?;
        let hits = app
            .search
            .lock()
            .related(temp.path(), &app.models, model, query)?;
        assert!(hits.iter().any(|r| r["id"] == id && r["related"] == true));
    }
    app.remove_model("english")?;
    assert!(app.models.embedding("english")?.is_none());
    assert_eq!(app.search("budget")?, json!([{"id":id,"start":17.5}]));
    Ok(())
}

#[test]
fn calendar_connected_during_setup_survives_restart_without_auto_recording() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let path = temp.path().join("team.ics");
    fs::write(&path, "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n")?;
    let app = Application::open(temp.path(), temp.path())?;
    app.calendar.add("file", path.to_str().unwrap())?;
    app.configure(json!({"onboarded": true}))?;
    drop(app);
    let reopened = Application::open(temp.path(), temp.path())?;
    let state = reopened.snapshot()?;
    assert_eq!(state["calendar"]["sources"][0]["name"], "team.ics");
    assert_eq!(state["settings"]["auto"], json!([]));
    assert_eq!(state["settings"]["onboarded"], true);
    Ok(())
}

#[test]
fn renaming_a_speaker_updates_the_meeting_and_exports_only_matching_lines() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let app = Application::open(temp.path(), temp.path())?;
    let id = seed(&app)?;
    app.library.lock().update(
        &id,
        json!({"segments":[
            {"speaker":"Speaker 1","start":1,"text":"First"},
            {"speaker":"You","start":2,"text":"Second"},
            {"speaker":"Speaker 1","start":3,"text":"Third"}
        ]}),
    )?;
    let rename = |name: &str| {
        app.edit(
            &id,
            &json!({"renameSpeaker":{"speaker":"Speaker 1","name":name}}),
        )
    };
    assert!(rename("invalid\nname").is_err());
    rename("  Maya  ")?;
    for ext in ["md", "txt"] {
        let file = temp.path().join(ext);
        app.export(&id, ext, |_| Ok(Some(file.clone())))?;
        let text = fs::read_to_string(&file)?;
        assert_eq!(text.matches("Maya: ").count(), 2);
        assert!(text.contains("You: Second"));
    }
    rename("")?;
    assert!(app.library.lock().get(&id)?["segments"][0]
        .get("speakerName")
        .is_none());
    Ok(())
}
