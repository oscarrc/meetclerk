use anyhow::{Context, Result, ensure};
use meetclerk_core::Library;
use serde_json::{Value, json};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{Child, ChildStdout, Command, Stdio},
};
use tempfile::tempdir;

struct Client {
    child: Child,
    output: BufReader<ChildStdout>,
}

impl Client {
    fn connect(dir: &Path, token: String) -> Result<Self> {
        let mut child = Command::new(env!("CARGO_BIN_EXE_meetclerk-mcp"))
            .arg(format!("--user-data-dir={}", dir.display()))
            .env("MEETCLERK_TOKEN", token)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()?;
        let output = BufReader::new(child.stdout.take().unwrap());
        let mut client = Self { child, output };
        client.request(
            "initialize",
            json!({
                "protocolVersion":"2025-06-18","capabilities":{},
                "clientInfo":{"name":"meetclerk-test","version":"1"}
            }),
        )?;
        writeln!(
            client.child.stdin.as_mut().unwrap(),
            "{}",
            json!({"jsonrpc":"2.0","method":"notifications/initialized"})
        )?;
        Ok(client)
    }

    fn request(&mut self, method: &str, params: Value) -> Result<Value> {
        writeln!(
            self.child.stdin.as_mut().unwrap(),
            "{}",
            json!({"jsonrpc":"2.0","id":1,"method":method,"params":params})
        )?;
        let mut line = String::new();
        self.output.read_line(&mut line)?;
        let mut response: Value = serde_json::from_str(&line)?;
        ensure!(response["error"].is_null(), "{response}");
        Ok(response["result"].take())
    }

    fn call(&mut self, name: &str, args: Value) -> Result<Value> {
        self.request("tools/call", json!({"name":name,"arguments":args}))
    }

    fn read(&mut self, name: &str, args: Value) -> Result<Value> {
        let result = self.call(name, args)?;
        ensure!(result["isError"] != true, "{result}");
        Ok(serde_json::from_str(
            result["content"][0]["text"]
                .as_str()
                .context("Expected text")?,
        )?)
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        drop(self.child.stdin.take());
        let _ = self.child.wait();
    }
}

#[test]
fn stdio_enforces_current_grants_private_events_and_time_ranges() -> Result<()> {
    let dir = tempdir()?;
    let lib = Library::open(dir.path())?;
    let save = |patch: Value| -> Result<Value> {
        let m = lib.begin(json!({"title":"Budget"}))?;
        let id = m["id"].as_str().unwrap();
        lib.update(id,json!({
            "status":"Ready","pending":false,"sourceId":"public","notes":"personal",
            "summary":"Decisions\n• Approved\n## Action items\n| Task | Owner | Due |\n| --- | --- | --- |\n| Test | Alex | — |",
            "segments":[{"start":0,"end":3,"text":"first"},{"start":3,"end":7,"text":"second"}]
        }))?;
        Ok(lib.update(id, patch)?["id"].take())
    };
    let id = save(json!({}))?;
    let hidden = [
        save(json!({"private":true}))?,
        save(json!({"pending":true}))?,
        save(json!({"eventId":"later-private"}))?,
        save(json!({"sourceId":"excluded"}))?,
        save(json!({"test":true}))?,
        save(json!({"status":"Recording"}))?,
    ];
    lib.configure(json!({"excluded":["excluded"]}))?;
    fs::write(
        dir.path().join("calendars.json"),
        json!([{"events":[
            {"start":4102444800000_i64,"sourceId":"public","title":"Budget"},
            {"start":0,"sourceId":"public"},
            {"start":4102444800000_i64,"sourceId":"public","id":"later-private","private":true},
            {"start":4102444800000_i64,"sourceId":"excluded"}
        ]}])
        .to_string(),
    )?;
    let mut basic = Client::connect(dir.path(), lib.grant("basic", false)?)?;
    let mut full = Client::connect(dir.path(), lib.grant("full", true)?)?;
    let tools = full.request("tools/list", json!({}))?;
    let tools = tools["tools"].as_array().unwrap();
    assert_eq!(tools.len(), 7);
    assert!(
        tools
            .iter()
            .all(|tool| tool["annotations"]["readOnlyHint"] == true)
    );
    assert_eq!(
        basic
            .read("list_meetings", json!({}))?
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        basic
            .read("upcoming_events", json!({}))?
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let details = basic.read("get_meeting", json!({"id":id}))?;
    assert!(details["segments"].is_null() && details["notes"].is_null());
    assert_eq!(
        basic.read("get_decisions", json!({"id":id}))?,
        json!(["Approved"])
    );
    assert_eq!(
        basic.read("get_action_items", json!({"id":id}))?,
        json!(["Test | Alex | —"])
    );
    assert_eq!(
        basic.read("search_meetings", json!({"query":"APPROVED"}))?[0]["id"],
        id
    );
    assert_eq!(
        basic.read("search_meetings", json!({"query":"second"}))?,
        json!([])
    );
    assert_eq!(
        full.read("search_meetings", json!({"query":"personal"}))?,
        json!([])
    );
    assert_eq!(
        full.read("search_meetings", json!({"query":"second"}))?[0]["segment"]["text"],
        "second"
    );
    let range = json!({"id":id,"start":3,"end":7});
    assert_eq!(
        basic.call("get_transcript", range.clone())?["isError"],
        true
    );
    assert_eq!(
        full.read("get_transcript", range)?,
        json!([{"start":3,"end":7,"text":"second"}])
    );
    for hidden_id in hidden {
        assert_eq!(
            full.call("get_meeting", json!({"id":hidden_id}))?["isError"],
            true
        );
        assert_eq!(
            full.call("get_transcript", json!({"id":hidden_id,"start":0,"end":3}))?["isError"],
            true
        );
    }
    lib.configure(json!({"excluded":["excluded","public"]}))?;
    assert_eq!(full.read("list_meetings", json!({}))?, json!([]));
    assert_eq!(full.read("upcoming_events", json!({}))?, json!([]));
    assert!(
        lib.activity()?
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| entry["client"] == "full" && entry["tool"] == "get_transcript")
    );
    let clients = lib.clients()?;
    let grant = clients
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["name"] == "full")
        .unwrap();
    lib.revoke(grant["id"].as_str().unwrap())?;
    assert_eq!(full.call("list_meetings", json!({}))?["isError"], true);
    assert_eq!(basic.call("start_recording", json!({}))?["isError"], true);
    Ok(())
}
