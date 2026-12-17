//! Claude Code formats: hook output, the session inbox socket and transcripts.
use crate::ipc;
use serde_json::{Map, Value, json};
use std::{fs, io, path::Path};

/// What the phone decided for a pending permission request, question or plan.
#[derive(Debug, PartialEq)]
pub enum Answer {
    Allow,
    Deny(String),
    /// AskUserQuestion: question text -> chosen label (multi-select labels comma-joined).
    Answers(Map<String, Value>),
}

impl Answer {
    /// Parses `{"allow":true}`, `{"deny":"why"}` or `{"answers":{"Q":"A"}}`.
    pub fn from_json(v: &Value) -> Result<Answer, String> {
        if v["allow"] == true {
            return Ok(Answer::Allow);
        }
        if let Some(m) = v.get("deny") {
            return Ok(Answer::Deny(
                m.as_str().unwrap_or("Denied from phone").into(),
            ));
        }
        if let Some(a) = v["answers"].as_object() {
            return Ok(Answer::Answers(a.clone()));
        }
        Err(r#"answer must be {"allow":true}, {"deny":"reason"} or {"answers":{"question":"label"}}"#.into())
    }
}

/// What the phone shows for a pending request.
pub fn kind_of(tool_name: &str) -> &'static str {
    match tool_name {
        "AskUserQuestion" => "question",
        "ExitPlanMode" => "plan",
        _ => "permission",
    }
}

/// The PermissionRequest hook output for an answer. Verified on Claude Code 2.1.345:
/// this (not PreToolUse) lets the desktop card and the phone race, first answer wins.
/// AskUserQuestion and ExitPlanMode only run on an allow that carries `updatedInput`.
pub fn permission_output(tool_name: &str, tool_input: &Value, answer: &Answer) -> Value {
    let decision = match answer {
        Answer::Allow if tool_name == "ExitPlanMode" => {
            json!({"behavior": "allow", "updatedInput": tool_input})
        }
        Answer::Allow => json!({"behavior": "allow"}),
        Answer::Deny(message) => json!({"behavior": "deny", "message": message}),
        Answer::Answers(answers) => {
            let mut input = tool_input.clone();
            if let Some(o) = input.as_object_mut() {
                o.insert("answers".into(), Value::Object(answers.clone()));
            }
            json!({"behavior": "allow", "updatedInput": input})
        }
    };
    json!({"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": decision}})
}

/// Delivers a user message to a live session without the plugin. Claude shows it as
/// "Message from another session" and the model sees a wrapper saying it is not from
/// the user. With the session's `token` the first line authenticates (required on Windows).
pub fn send_to_inbox(sock: &str, token: Option<&str>, text: &str) -> io::Result<()> {
    let mut conn = ipc::connect_inbox(sock)?;
    if let Some(t) = token {
        writeln!(conn, "{}", json!({"type": "auth", "token": t}))?;
    }
    writeln!(
        conn,
        "{}",
        json!({"type": "user", "message": {"role": "user", "content": text}})
    )
}

const PEER_HEAD: &str = "Another Claude session sent a message:\n";
const PEER_TAIL: &str = "\n\nThis came from another Claude session";

/// The chat items of one transcript line: text messages, and one `tool` item per tool
/// call. Thinking, tool results and Claude's own meta rows are left out.
pub fn items(line: &str) -> Vec<Value> {
    let Ok(o) = serde_json::from_str::<Value>(line) else {
        return vec![];
    };
    let role = match o["type"].as_str() {
        Some(r @ ("user" | "assistant")) => r,
        _ => return vec![],
    };
    let origin = o["origin"]["kind"].as_str();
    if o["isMeta"] == true && origin != Some("peer") {
        return vec![];
    }
    let base = |mut v: Value| {
        for key in ["uuid", "timestamp"] {
            if let Some(x) = o[key].as_str() {
                v[key] = x.into();
            }
        }
        v
    };
    let text_item = |text: String| {
        let mut v = json!({"role": role, "text": strip_peer(origin, text)});
        if let Some(k) = origin {
            v["origin"] = k.into();
        }
        base(v)
    };
    let blocks = match &o["message"]["content"] {
        Value::String(s) => return vec![text_item(s.clone())],
        Value::Array(b) => b,
        _ => return vec![],
    };
    let mut out = Vec::new();
    let mut text: Vec<&str> = Vec::new();
    for b in blocks {
        match b["type"].as_str() {
            Some("text") => text.extend(b["text"].as_str()),
            Some("tool_use") => {
                if !text.is_empty() {
                    out.push(text_item(text.join("\n")));
                    text.clear();
                }
                let name = b["name"].as_str().unwrap_or("");
                out.push(base(
                    json!({"role": "tool", "name": name, "summary": summary(&b["input"])}),
                ));
            }
            _ => {}
        }
    }
    if !text.is_empty() {
        out.push(text_item(text.join("\n")));
    }
    out
}

/// The session title a transcript line sets (Claude writes `custom-title` rows).
pub fn title_of(line: &str) -> Option<String> {
    if !line.contains("\"custom-title\"") {
        return None;
    }
    let o: Value = serde_json::from_str(line).ok()?;
    o["customTitle"].as_str().map(str::to_string)
}

/// A message sent through the inbox socket is stored wrapped; show what was sent.
fn strip_peer(origin: Option<&str>, text: String) -> String {
    if origin != Some("peer") {
        return text;
    }
    let Some(rest) = text.strip_prefix(PEER_HEAD) else {
        return text;
    };
    rest.split(PEER_TAIL).next().unwrap_or(rest).to_string()
}

pub fn summary(input: &Value) -> String {
    let s = [
        "command",
        "file_path",
        "path",
        "pattern",
        "url",
        "query",
        "description",
        "prompt",
    ]
    .iter()
    .find_map(|k| input[k].as_str().map(str::to_string))
    .or_else(|| {
        let q: Vec<&str> = input["questions"]
            .as_array()?
            .iter()
            .filter_map(|q| q["question"].as_str())
            .collect();
        (!q.is_empty()).then(|| q.join(" / "))
    })
    .or_else(|| {
        input["plan"]
            .as_str()
            .and_then(|p| p.lines().find(|l| !l.trim().is_empty()))
            .map(str::to_string)
    })
    .unwrap_or_else(|| input.to_string());
    match s.char_indices().nth(200) {
        Some((i, _)) => format!("{}…", &s[..i]),
        None => s,
    }
}

/// The last `limit` chat items of a session transcript.
/// shortcut: reads the whole file; seek from the end when transcripts get huge.
pub fn history(path: &Path, limit: usize) -> io::Result<Vec<Value>> {
    let mut out: Vec<Value> = fs::read_to_string(path)?.lines().flat_map(items).collect();
    let skip = out.len().saturating_sub(limit);
    Ok(out.split_off(skip))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_become_allow_with_updated_input() {
        let input = json!({"questions": [{"question": "Q?"}]});
        let mut a = Map::new();
        a.insert("Q?".into(), "yes".into());
        let out = permission_output("AskUserQuestion", &input, &Answer::Answers(a));
        let d = &out["hookSpecificOutput"]["decision"];
        assert_eq!(d["behavior"], "allow");
        assert_eq!(d["updatedInput"]["answers"]["Q?"], "yes");
        assert_eq!(d["updatedInput"]["questions"], input["questions"]);
    }

    #[test]
    fn allow_and_deny_shapes() {
        let none = json!({});
        assert_eq!(
            permission_output("Bash", &none, &Answer::Allow)["hookSpecificOutput"]["decision"],
            json!({"behavior": "allow"})
        );
        let d = permission_output("Bash", &none, &Answer::Deny("no".into()));
        assert_eq!(
            d["hookSpecificOutput"]["decision"],
            json!({"behavior": "deny", "message": "no"})
        );
        let plan = json!({"plan": "1. do it"});
        let d = permission_output("ExitPlanMode", &plan, &Answer::Allow);
        assert_eq!(
            d["hookSpecificOutput"]["decision"],
            json!({"behavior": "allow", "updatedInput": plan})
        );
    }

    #[test]
    fn parses_answers_and_rejects_junk() {
        assert_eq!(
            Answer::from_json(&json!({"allow": true})),
            Ok(Answer::Allow)
        );
        assert_eq!(
            Answer::from_json(&json!({"deny": null})),
            Ok(Answer::Deny("Denied from phone".into()))
        );
        assert!(Answer::from_json(&json!({"allow": false})).is_err());
        assert!(Answer::from_json(&json!({})).is_err());
    }

    #[test]
    fn items_keep_text_and_tool_calls() {
        let l = json!({"type": "assistant", "uuid": "u1", "message": {"content": [
            {"type": "thinking", "thinking": "x"}, {"type": "text", "text": "Let me look."},
            {"type": "tool_use", "name": "Bash", "input": {"command": "ls", "description": "list"}},
            {"type": "text", "text": "Done."}]}});
        assert_eq!(
            items(&l.to_string()),
            vec![
                json!({"role": "assistant", "text": "Let me look.", "uuid": "u1"}),
                json!({"role": "tool", "name": "Bash", "summary": "ls", "uuid": "u1"}),
                json!({"role": "assistant", "text": "Done.", "uuid": "u1"}),
            ]
        );
        let result = json!({"type": "user", "message": {"content": [{"type": "tool_result", "content": "out"}]}});
        assert!(items(&result.to_string()).is_empty());
        let meta = json!({"type": "user", "isMeta": true, "message": {"content": "<local-command-stdout>"}});
        assert!(items(&meta.to_string()).is_empty());
        assert!(items("not json").is_empty());
    }

    #[test]
    fn peer_messages_show_what_was_sent() {
        let text = format!("{PEER_HEAD}from phone{PEER_TAIL} — not typed by your user, ...");
        let l = json!({"type": "user", "isMeta": true, "origin": {"kind": "peer"}, "message": {"content": text}});
        assert_eq!(
            items(&l.to_string()),
            vec![json!({"role": "user", "text": "from phone", "origin": "peer"})]
        );
        let asuser = json!({"type": "user", "origin": {"kind": "plugin", "name": "oarlo", "asUser": true}, "message": {"content": "hi"}});
        assert_eq!(items(&asuser.to_string())[0]["origin"], "plugin");
    }

    #[test]
    fn titles_come_from_custom_title_rows() {
        assert_eq!(
            title_of(r#"{"type":"custom-title","customTitle":"Fix login"}"#),
            Some("Fix login".into())
        );
        assert_eq!(title_of(r#"{"type":"user"}"#), None);
    }

    #[test]
    fn summary_is_short() {
        assert_eq!(summary(&json!({"file_path": "/a"})), "/a");
        assert_eq!(summary(&json!({"x": 1})), r#"{"x":1}"#);
        assert_eq!(
            summary(&json!({"questions": [{"question": "A?"}, {"question": "B?"}]})),
            "A? / B?"
        );
        assert_eq!(summary(&json!({"plan": "\n# Plan\n1. x"})), "# Plan");
        assert_eq!(
            summary(&json!({"command": "é".repeat(300)}))
                .chars()
                .count(),
            201
        );
    }

    #[test]
    fn history_takes_the_last_items() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("t.jsonl");
        let lines = [
            json!({"type": "user", "message": {"content": "hi"}}),
            json!({"type": "summary"}),
            json!({"type": "assistant", "message": {"content": [{"type": "text", "text": "hello"}]}}),
        ];
        fs::write(&p, lines.map(|l| l.to_string()).join("\n") + "\n").unwrap();
        assert_eq!(history(&p, 10).unwrap().len(), 2);
        assert_eq!(
            history(&p, 1).unwrap(),
            vec![json!({"role": "assistant", "text": "hello"})]
        );
    }
}
