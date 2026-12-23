use crate::{Window, MAX_EVENTS};
use anyhow::{bail, ensure, Context, Result};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{DateTime, Local, NaiveDate};
use reqwest::{blocking::Client, Url};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};
use tiny_http::{Method, Response, Server};

pub(super) struct Provider {
    pub name: &'static str,
    google: bool,
    auth: &'static str,
    token: &'static str,
    scope: &'static str,
    events: &'static str,
}

fn nonce() -> Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes)?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

impl Provider {
    pub fn new(kind: &str) -> Result<Self> {
        match kind {
            "google" => Ok(Self {
                name: "Google Calendar",
                google: true,
                auth: "https://accounts.google.com/o/oauth2/v2/auth",
                token: "https://oauth2.googleapis.com/token",
                scope: "https://www.googleapis.com/auth/calendar.events.readonly",
                events: "https://www.googleapis.com/calendar/v3/calendars/primary/events",
            }),
            "microsoft" => Ok(Self {
                name: "Outlook",
                google: false,
                auth: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
                token: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
                scope: "offline_access https://graph.microsoft.com/Calendars.Read",
                events: "https://graph.microsoft.com/v1.0/me/calendarView",
            }),
            _ => bail!("Choose a calendar source."),
        }
    }

    pub fn connect(&self, http: &Client, value: &str) -> Result<(String, Value)> {
        let config = if self.google && value.starts_with('{') {
            serde_json::from_str::<Value>(value)
                .context("Enter the complete Google desktop client JSON.")?["installed"]
                .take()
        } else {
            json!({"client_id":value})
        };
        let id = config["client_id"]
            .as_str()
            .context("Enter the desktop client ID.")?;
        ensure!(
            !id.is_empty()
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b)),
            "Invalid desktop client ID."
        );
        let mut credentials = json!({"client_id":id});
        if let Some(secret) = config["client_secret"].as_str() {
            credentials["client_secret"] = json!(secret);
        }
        let server = Server::http("127.0.0.1:0")
            .map_err(|_| anyhow::anyhow!("Could not open the calendar login callback."))?;
        let port = server.server_addr().to_ip().unwrap().port();
        let host = if self.google {
            "127.0.0.1"
        } else {
            "localhost"
        };
        let redirect = format!("http://{host}:{port}");
        let state = nonce()?;
        let verifier = nonce()?;
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        let mut url = Url::parse(self.auth)?;
        url.query_pairs_mut().extend_pairs([
            ("client_id", id),
            ("response_type", "code"),
            ("scope", self.scope),
            ("state", &state),
            ("redirect_uri", &redirect),
            ("code_challenge_method", "S256"),
            ("code_challenge", &challenge),
        ]);
        if self.google {
            url.query_pairs_mut()
                .extend_pairs([("access_type", "offline"), ("prompt", "consent")]);
        }
        open::that(url.as_str()).map_err(|_| anyhow::anyhow!("Could not open your browser."))?;
        let code = callback(server, &redirect, &state)?;
        self.exchange(
            http,
            credentials,
            json!({
                "grant_type": "authorization_code", "code": code,
                "redirect_uri": redirect, "code_verifier": verifier,
            }),
        )
    }

    pub fn renew(&self, http: &Client, credentials: Value) -> Result<(String, Value)> {
        self.exchange(http, credentials, json!({"grant_type":"refresh_token"}))
    }

    fn exchange(
        &self,
        http: &Client,
        mut credentials: Value,
        mut form: Value,
    ) -> Result<(String, Value)> {
        form.as_object_mut().unwrap().extend(
            credentials
                .as_object()
                .context("Invalid credentials")?
                .clone(),
        );
        let res = http.post(self.token).form(&form).send()?;
        ensure!(
            res.status().is_success(),
            "Calendar authorization failed. Check your desktop app credentials and sign in again."
        );
        let tokens: Value = res.json()?;
        if let Some(refresh) = tokens["refresh_token"].as_str() {
            credentials["refresh_token"] = json!(refresh);
        }
        ensure!(
            credentials["refresh_token"].is_string(),
            "Calendar needs permission for offline access."
        );
        let access = tokens["access_token"]
            .as_str()
            .context("Missing access token")?;
        Ok((access.to_owned(), credentials))
    }

    pub fn events(&self, http: &Client, token: &str, window: Window) -> Result<Vec<Value>> {
        let mut base = Url::parse(self.events)?;
        let from = window.from.to_rfc3339();
        let to = window.to.to_rfc3339();
        if self.google {
            base.query_pairs_mut().extend_pairs([
                ("singleEvents", "true"),
                ("timeMin", &from),
                ("timeMax", &to),
                ("maxResults", "1000"),
            ]);
        } else {
            base.query_pairs_mut().extend_pairs([
                ("startDateTime", from.as_str()),
                ("endDateTime", &to),
                ("$top", "500"),
                (
                    "$select",
                    "id,subject,start,end,attendees,isAllDay,isCancelled,sensitivity",
                ),
            ]);
        }
        let mut next = base.clone();
        let mut events = Vec::new();
        for _ in 0..50 {
            ensure!(
                next.origin() == base.origin(),
                "Invalid calendar continuation."
            );
            let mut request = http.get(next).bearer_auth(token);
            if !self.google {
                request = request.header("Prefer", "outlook.timezone=\"UTC\"");
            }
            let res = request.send()?;
            ensure!(res.status().is_success(), "Calendar access failed.");
            let page: Value = res.json()?;
            let items = page[if self.google { "items" } else { "value" }]
                .as_array()
                .context("Missing calendar items")?;
            for item in items {
                if item["status"] == "cancelled" || item["isCancelled"] == true {
                    continue;
                }
                events.push(event(item)?);
                ensure!(events.len() <= MAX_EVENTS, "Too many calendar events.");
            }
            if self.google {
                let Some(token) = page["nextPageToken"].as_str() else {
                    return Ok(events);
                };
                next = base.clone();
                next.query_pairs_mut().append_pair("pageToken", token);
            } else {
                let Some(url) = page["@odata.nextLink"].as_str() else {
                    return Ok(events);
                };
                next = Url::parse(url)?;
            }
        }
        bail!("Invalid calendar continuation.")
    }
}

fn callback(server: Server, redirect: &str, state: &str) -> Result<String> {
    let deadline = Instant::now() + Duration::from_secs(180);
    let base = Url::parse(redirect)?;
    while Instant::now() < deadline {
        let Some(req) = server.recv_timeout(deadline.saturating_duration_since(Instant::now()))?
        else {
            break;
        };
        let url = base.join(req.url());
        if req.method() != &Method::Get
            || !url.as_ref().is_ok_and(|url| {
                url.origin() == base.origin()
                    && url.path() == "/"
                    && url.query_pairs().any(|(k, v)| k == "state" && v == state)
            })
        {
            let _ = req.respond(Response::empty(400));
            continue;
        }
        let code = url?
            .query_pairs()
            .find(|(k, _)| k == "code")
            .map(|(_, v)| v.into_owned());
        let _ = req.respond(
            Response::from_string("Return to Meetclerk. You can close this tab.").with_header(
                "Cache-Control: no-store"
                    .parse::<tiny_http::Header>()
                    .unwrap(),
            ),
        );
        return code.context("Calendar sign-in was declined.");
    }
    bail!("Calendar sign-in timed out.")
}

fn timestamp(date: &Value, all_day: bool) -> Result<i64> {
    let raw = date["date"]
        .as_str()
        .or_else(|| date["dateTime"].as_str())
        .context("Missing time")?;
    if all_day {
        let day = NaiveDate::parse_from_str(raw.get(..10).context("Invalid date")?, "%Y-%m-%d")?;
        return Ok(day
            .and_hms_opt(0, 0, 0)
            .unwrap()
            .and_local_timezone(Local)
            .earliest()
            .context("Invalid time")?
            .timestamp_millis());
    }
    let time = DateTime::parse_from_rfc3339(raw).or_else(|e| {
        if date["timeZone"] == "UTC" {
            DateTime::parse_from_rfc3339(&format!("{raw}Z"))
        } else {
            Err(e)
        }
    })?;
    Ok(time.timestamp_millis())
}

fn event(item: &Value) -> Result<Value> {
    let all_day = item["isAllDay"] == true || item["start"]["date"].is_string();
    let participants: Vec<_> = item["attendees"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|p| {
            p["displayName"]
                .as_str()
                .or_else(|| p["email"].as_str())
                .or_else(|| p["emailAddress"]["name"].as_str())
                .or_else(|| p["emailAddress"]["address"].as_str())
        })
        .collect();
    let private = matches!(
        item["visibility"]
            .as_str()
            .or_else(|| item["sensitivity"].as_str()),
        Some("private" | "personal" | "confidential")
    );
    let title = item["summary"]
        .as_str()
        .or_else(|| item["subject"].as_str())
        .unwrap_or("Untitled meeting");
    let key = item["id"].as_str().context("Missing provider event ID")?;
    Ok(json!({
        "key": key, "title": title, "allDay": all_day, "private": private,
        "participants": participants, "start": timestamp(&item["start"],all_day)?,
        "end":timestamp(&item["end"],all_day)?,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_dates_and_privacy_agree() -> Result<()> {
        let google = event(&json!({
            "id":"a", "summary":"Board", "start":{"dateTime":"2026-01-01T10:00:00+01:00"},
            "end":{"dateTime":"2026-01-01T11:00:00+01:00"},
            "attendees":[{"displayName":"Sam"}], "visibility":"private"
        }))?;
        let outlook = event(&json!({
            "id":"a", "subject":"Board", "start":{"dateTime":"2026-01-01T09:00:00.0000000","timeZone":"UTC"},
            "end":{"dateTime":"2026-01-01T10:00:00.0000000","timeZone":"UTC"},
            "attendees":[{"emailAddress":{"name":"Sam"}}], "sensitivity":"confidential"
        }))?;
        assert_eq!(google, outlook);
        assert_eq!(google["private"], true);
        assert_eq!(google["participants"], json!(["Sam"]));
        assert_eq!(google["start"], 1767258000000_i64);
        Ok(())
    }

    #[test]
    fn local_sign_in_accepts_only_the_expected_callback() -> Result<()> {
        let server = Server::http("127.0.0.1:0").unwrap();
        let base = format!("http://{}", server.server_addr());
        let address = base.clone();
        let response = std::thread::spawn(move || callback(server, &address, "expected"));
        let http = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(3))
            .build()?;
        for bad in ["/?code=x&state=no", "/another?code=x&state=expected"] {
            assert_eq!(http.get(format!("{base}{bad}")).send()?.status(), 400);
        }
        let good = http
            .get(format!("{base}/?code=approved&state=expected"))
            .send()?;
        assert_eq!(good.status(), 200);
        assert_eq!(response.join().unwrap()?, "approved");
        Ok(())
    }
}
