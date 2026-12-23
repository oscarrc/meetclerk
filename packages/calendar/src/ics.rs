use crate::{Window, MAX_EVENTS};
use anyhow::{ensure, Context, Result};
use chrono::{DateTime, Days, Duration, NaiveDate, NaiveDateTime, TimeZone};
use ical::{property::Property, IcalParser};
use rrule::{RRule, RRuleSet, Tz, Unvalidated};
use serde_json::{json, Value};
use std::collections::HashMap;

fn field<'a>(props: &'a [Property], key: &str) -> Option<&'a Property> {
    props.iter().find(|p| p.name.eq_ignore_ascii_case(key))
}
fn text<'a>(props: &'a [Property], key: &str) -> Option<&'a str> {
    field(props, key)?.value.as_deref()
}
fn param<'a>(prop: &'a Property, key: &str) -> Option<&'a str> {
    prop.params
        .as_ref()?
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(key))?
        .1
        .first()
        .map(String::as_str)
}

fn date(prop: &Property, raw: &str) -> Result<DateTime<Tz>> {
    let tz = if raw.ends_with('Z') {
        Tz::UTC
    } else if let Some(zone) = param(prop, "TZID") {
        zone.trim_start_matches('/')
            .parse::<chrono_tz::Tz>()?
            .into()
    } else {
        Tz::LOCAL
    };
    let local = if raw.len() == 8 {
        NaiveDate::parse_from_str(raw, "%Y%m%d")?
            .and_hms_opt(0, 0, 0)
            .unwrap()
    } else {
        NaiveDateTime::parse_from_str(raw.trim_end_matches('Z'), "%Y%m%dT%H%M%S")?
    };
    tz.from_local_datetime(&local)
        .earliest()
        .context("Invalid event date")
}

fn timestamp(prop: &Property) -> Result<DateTime<Tz>> {
    date(prop, prop.value.as_deref().context("Missing date")?)
}

fn span(props: &[Property], start: DateTime<Tz>, fallback: Duration) -> Result<Duration> {
    if let Some(end) = field(props, "DTEND") {
        return Ok(timestamp(end)? - start);
    }
    if let Some(duration) = text(props, "DURATION") {
        return duration
            .parse::<iso8601_duration::Duration>()
            .ok()
            .and_then(|v| v.to_chrono())
            .context("Invalid duration");
    }
    Ok(fallback)
}

fn participants(props: &[Property]) -> Vec<String> {
    props
        .iter()
        .filter(|p| p.name.eq_ignore_ascii_case("ATTENDEE"))
        .filter_map(|p| {
            param(p, "CN")
                .or_else(|| {
                    p.value
                        .as_deref()
                        .map(|email| email.strip_prefix("mailto:").unwrap_or(email))
                })
                .map(str::to_owned)
        })
        .collect()
}

fn instances(
    props: &[Property],
    start: DateTime<Tz>,
    duration: Duration,
    window: Window,
) -> Result<Vec<DateTime<Tz>>> {
    let mut set = RRuleSet::new(start).rdate(start);
    for p in props {
        let Some(raw) = &p.value else { continue };
        match p.name.to_uppercase().as_str() {
            "RRULE" => {
                let rule = raw.parse::<RRule<Unvalidated>>()?.validate(start)?;
                set = set.rrule(rule);
            }
            "EXDATE" | "RDATE" => {
                for value in raw.split(',') {
                    let dt = date(p, value)?;
                    set = if p.name.eq_ignore_ascii_case("EXDATE") {
                        set.exdate(dt)
                    } else {
                        set.rdate(dt)
                    };
                }
            }
            _ => (),
        }
    }
    let from = window
        .from
        .checked_sub_signed(duration)
        .context("Invalid calendar duration")?
        .with_timezone(&Tz::UTC);
    let to = window.to.with_timezone(&Tz::UTC);
    let mut result = Vec::new();
    for (index, dt) in (&set.limit()).into_iter().enumerate() {
        ensure!(index < 100_000, "Series exceeds supported length");
        if dt > to {
            break;
        }
        if dt >= from && result.last() != Some(&dt) {
            result.push(dt);
            ensure!(result.len() <= MAX_EVENTS, "Too many calendar events.");
        }
    }
    Ok(result)
}

pub(super) fn parse(text_input: &str, window: Window) -> Result<Vec<Value>> {
    let calendar = IcalParser::new(text_input.trim().as_bytes())
        .next()
        .context("Expected iCalendar data")??;
    let mut result = Vec::new();
    if text(&calendar.properties, "METHOD").is_some_and(|s| s.eq_ignore_ascii_case("CANCEL")) {
        return Ok(result);
    }
    let mut overrides = HashMap::new();
    let mut remaining_bytes = 32 * 1024 * 1024usize;
    for event in &calendar.events {
        let props = &event.properties;
        if let (Some(uid), Some(original)) = (text(props, "UID"), field(props, "RECURRENCE-ID")) {
            overrides.insert((uid, timestamp(original)?.timestamp_millis()), props);
        }
    }
    for event in &calendar.events {
        let base = &event.properties;
        if field(base, "RECURRENCE-ID").is_some() || cancelled(base) {
            continue;
        }
        let Some(dtstart) = field(base, "DTSTART") else {
            continue;
        };
        let uid = text(base, "UID").context("Missing event UID")?;
        let first = timestamp(dtstart)?;
        let all_day = text(base, "DTSTART").is_some_and(|v| v.len() == 8);
        let fallback = if all_day {
            first
                .checked_add_days(Days::new(1))
                .context("Invalid all-day event")?
                - first
        } else {
            Duration::zero()
        };
        let duration = span(base, first, fallback)?;
        ensure!(duration >= Duration::zero(), "Invalid duration");
        let repeats = field(base, "RRULE").is_some() || field(base, "RDATE").is_some();
        let dates = if repeats {
            instances(base, first, duration, window)?
        } else {
            vec![first]
        };
        let attendees = participants(base);
        let days = if all_day {
            let last = first
                .checked_add_signed(duration)
                .context("Invalid date range")?;
            Some(Days::new(
                (last.date_naive() - first.date_naive()).num_days() as u64,
            ))
        } else {
            None
        };
        for occurrence in dates {
            let original = occurrence.timestamp_millis();
            let change = overrides
                .get(&(uid, original))
                .map_or(&[][..], |p| p.as_slice());
            if cancelled(change) {
                continue;
            }
            let start = field(change, "DTSTART")
                .map(timestamp)
                .transpose()?
                .unwrap_or(occurrence);
            let default = if let Some(days) = days {
                start
                    .checked_add_days(days)
                    .context("Invalid all-day event")?
                    - start
            } else {
                duration
            };
            let end = start
                .checked_add_signed(span(change, start, default)?)
                .context("Invalid end")?;
            let get = |key| text(change, key).or_else(|| text(base, key));
            let title = get("SUMMARY")
                .unwrap_or("Untitled meeting")
                .replace("\\,", ",")
                .replace("\\;", ";")
                .replace("\\n", "\n")
                .replace("\\\\", "\\");
            let private = matches!(
                get("CLASS").unwrap_or("").to_ascii_uppercase().as_str(),
                "PRIVATE" | "CONFIDENTIAL"
            );
            let key = if repeats {
                json!([uid, original])
            } else {
                json!([uid, ""])
            };
            let guests = if field(change, "ATTENDEE").is_some() {
                participants(change)
            } else {
                attendees.clone()
            };
            let size =
                uid.len() + title.len() + guests.iter().map(|name| name.len() + 32).sum::<usize>();
            remaining_bytes = remaining_bytes
                .checked_sub(size)
                .context("Expanded calendar is too large")?;
            result.push(json!({
                "key": key, "title": title, "start": start.timestamp_millis(),
                "end": end.timestamp_millis(), "allDay": all_day,
                "private": private, "participants": guests,
            }));
            ensure!(result.len() <= MAX_EVENTS, "Too many calendar events.");
        }
    }
    Ok(result)
}

fn cancelled(props: &[Property]) -> bool {
    text(props, "STATUS").is_some_and(|s| s.eq_ignore_ascii_case("CANCELLED"))
}
