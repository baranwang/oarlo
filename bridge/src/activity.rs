//! What paired devices did on this host, for the desktop's Activity page and `oarlo
//! activity`: allowed, denied, answered, sent a message, stopped, connected, disconnected.
//! Kept 30 days in `activity.jsonl` under the bridge home (mode 600). Never message text.
use serde_json::{Value, json};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    os::unix::fs::OpenOptionsExt,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

const KEEP: u64 = 30 * 24 * 3600;

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Appends one entry: `action`, the device, and what it touched.
pub fn log(
    home: &Path,
    device: &str,
    device_name: &str,
    action: &str,
    session: &str,
    detail: &str,
) {
    let line = json!({"ts": now(), "device": device, "device_name": device_name, "action": action,
                      "session": session, "detail": detail});
    let f = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .mode(0o600)
        .open(home.join("activity.jsonl"));
    if let Ok(mut f) = f {
        let _ = writeln!(f, "{line}");
    }
}

/// The last 30 days, newest first, optionally only one device's or one action's.
pub fn list(home: &Path, device: Option<&str>, action: Option<&str>) -> Vec<Value> {
    let Ok(f) = fs::File::open(home.join("activity.jsonl")) else {
        return vec![];
    };
    let since = now().saturating_sub(KEEP);
    let mut out: Vec<Value> = BufReader::new(f)
        .lines()
        .map_while(Result::ok)
        .filter_map(|l| serde_json::from_str::<Value>(&l).ok())
        .filter(|v| v["ts"].as_u64().unwrap_or(0) >= since)
        .filter(|v| device.is_none_or(|d| v["device"] == d))
        .filter(|v| action.is_none_or(|a| v["action"] == a))
        .collect();
    out.reverse();
    out.truncate(1000);
    out
}

/// Drops entries older than 30 days (run when the daemon starts).
pub fn prune(home: &Path) {
    let p = home.join("activity.jsonl");
    let Ok(text) = fs::read_to_string(&p) else {
        return;
    };
    let since = now().saturating_sub(KEEP);
    let kept: String = text
        .lines()
        .filter(|l| {
            serde_json::from_str::<Value>(l).is_ok_and(|v| v["ts"].as_u64().unwrap_or(0) >= since)
        })
        .map(|l| format!("{l}\n"))
        .collect();
    if kept.len() != text.len() {
        let _ = fs::write(&p, kept);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn logs_filters_and_keeps_newest_first() {
        let dir = tempfile::tempdir().unwrap();
        log(
            dir.path(),
            "d1",
            "iPhone",
            "allowed",
            "Fix the bug",
            "Bash · npm test",
        );
        log(dir.path(), "d2", "iPad", "connected", "", "Local network");
        assert_eq!(list(dir.path(), None, None)[0]["device"], "d2");
        assert_eq!(list(dir.path(), Some("d1"), None).len(), 1);
        assert_eq!(list(dir.path(), None, Some("connected")).len(), 1);
        prune(dir.path());
        assert_eq!(list(dir.path(), None, None).len(), 2);
    }
}
