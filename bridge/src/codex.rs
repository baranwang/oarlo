//! Codex adapter: a client of the Codex app-server (JSON-RPC over a WebSocket on a Unix
//! socket). The bridge subscribes to every thread loaded in the shared app-server, so
//! it sees what the desktop app and `codex --remote` do and can answer their approvals;
//! whoever answers first wins, and the app-server tells the others it is resolved.
//! Verified against codex-cli 0.177.4.
use crate::{
    claude::{self, Answer},
    daemon::{Agent, Pending, Reply, Session, Shared, now},
    ws,
};
use serde_json::{Map, Value, json};
use std::{
    collections::HashMap,
    os::unix::net::UnixStream,
    path::Path,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc,
    },
    thread,
    time::Duration,
};
use tungstenite::client::IntoClientRequest;

const CALL_TIMEOUT: Duration = Duration::from_secs(30);
const RECONNECT: Duration = Duration::from_secs(3);
/// Poller ticks between looks for newly loaded threads.
const DISCOVER_EVERY: u64 = 3;

/// A live connection: requests go out through `out`, responses come back by id.
pub struct Conn {
    out: mpsc::Sender<Value>,
    next: AtomicU64,
    calls: Mutex<HashMap<u64, mpsc::Sender<Value>>>,
    alive: AtomicBool,
    /// Paths of file changes, by item id, for describing their approvals.
    files: Mutex<HashMap<String, Vec<String>>>,
}

impl Conn {
    /// Sends a request and waits for its result.
    pub fn call(&self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        self.calls.lock().unwrap().insert(id, tx);
        if self
            .out
            .send(json!({"method": method, "id": id, "params": params}))
            .is_err()
        {
            return Err("Codex is not connected".into());
        }
        let reply = rx.recv_timeout(CALL_TIMEOUT);
        self.calls.lock().unwrap().remove(&id);
        let reply = reply.map_err(|_| format!("Codex did not answer {method}"))?;
        match reply.get("error") {
            Some(e) => Err(format!(
                "{method}: {}",
                e["message"].as_str().unwrap_or("error")
            )),
            None => Ok(reply["result"].clone()),
        }
    }

    fn notify(&self, method: &str, params: Value) {
        let _ = self.out.send(json!({"method": method, "params": params}));
    }

    /// Answers a request the app-server made.
    pub fn respond(&self, id: &Value, result: Value) -> bool {
        self.alive.load(Ordering::Relaxed)
            && self.out.send(json!({"id": id, "result": result})).is_ok()
    }

    /// A new turn on an idle thread, or more input for the running one.
    pub fn send(&self, thread: &str, turn: Option<&str>, text: &str) -> Result<(), String> {
        let input = json!([{"type": "text", "text": text}]);
        match turn {
            Some(t) => self.call(
                "turn/steer",
                json!({"threadId": thread, "expectedTurnId": t, "input": input}),
            ),
            None => self.call("turn/start", json!({"threadId": thread, "input": input})),
        }
        .map(|_| ())
    }

    /// The last `limit` chat items of a thread.
    pub fn history(&self, thread: &str, limit: usize) -> Result<Vec<Value>, String> {
        let r = self.call(
            "thread/turns/list",
            json!({"threadId": thread, "limit": 20, "sortDirection": "desc", "itemsView": "full"}),
        )?;
        let turns = r["data"].as_array().cloned().unwrap_or_default();
        let mut out: Vec<Value> = turns
            .iter()
            .rev()
            .flat_map(|t| t["items"].as_array().cloned().unwrap_or_default())
            .flat_map(|i| items(&i))
            .collect();
        let skip = out.len().saturating_sub(limit);
        Ok(out.split_off(skip))
    }
}

/// Keeps a connection to the app-server at `sock`, reconnecting when it restarts.
pub fn run(st: &Shared, sock: &Path) {
    loop {
        // Without Codex's daemon there is nothing to connect to; try again later.
        if let Ok(stream) = UnixStream::connect(sock) {
            {
                if let Err(e) = session(st, stream) {
                    eprintln!("oarlo-bridge: Codex connection ended: {e}");
                }
                let mut g = st.lock().unwrap();
                g.codex = None;
                let gone: Vec<String> = g
                    .sessions
                    .iter()
                    .filter(|(_, s)| s.agent == Agent::Codex)
                    .map(|(id, _)| id.clone())
                    .collect();
                for sid in gone {
                    g.end_session(&sid);
                }
            }
        }
        thread::sleep(RECONNECT);
    }
}

fn session(st: &Shared, stream: UnixStream) -> Result<(), String> {
    let req = "ws://localhost/rpc"
        .into_client_request()
        .map_err(|e| e.to_string())?;
    let (mut socket, _) = tungstenite::client(req, stream).map_err(|e| e.to_string())?;
    socket
        .get_mut()
        .set_read_timeout(Some(ws::POLL))
        .map_err(|e| e.to_string())?;
    let (tx, rx) = mpsc::channel();
    let conn = Arc::new(Conn {
        out: tx,
        next: AtomicU64::new(1),
        calls: Mutex::default(),
        alive: AtomicBool::new(true),
        files: Mutex::default(),
    });

    // Calls block until the pump below reads their responses, so they run elsewhere.
    let (st2, conn2) = (st.clone(), conn.clone());
    thread::spawn(move || poll(&st2, &conn2));

    let result = ws::pump(&mut socket, &rx, |text| {
        let Ok(msg) = serde_json::from_str::<Value>(text) else {
            return;
        };
        match (msg.get("id"), msg["method"].as_str()) {
            (Some(id), None) => {
                if let Some(tx) = id
                    .as_u64()
                    .and_then(|id| conn.calls.lock().unwrap().remove(&id))
                {
                    let _ = tx.send(msg);
                }
            }
            (Some(_), Some(method)) => on_request(st, &conn, method, &msg),
            (None, Some(method)) => on_notification(st, &conn, method, &msg["params"]),
            _ => {}
        }
    });
    conn.alive.store(false, Ordering::Relaxed);
    result.map_err(|e| e.to_string())
}

fn status_of(s: &Value) -> &'static str {
    if s["type"] == "active" {
        "working"
    } else {
        "idle"
    }
}

/// Handshake, then: find loaded threads, subscribe to each (a thread with no turn yet
/// cannot be resumed, so that is retried), until the connection drops.
fn poll(st: &Shared, conn: &Arc<Conn>) {
    let init = json!({"clientInfo": {"name": "oarlo_bridge", "title": "Oarlo Bridge", "version": env!("CARGO_PKG_VERSION")}});
    if let Err(e) = conn.call("initialize", init) {
        eprintln!("oarlo-bridge: Codex initialize failed: {e}");
        return;
    }
    conn.notify("initialized", json!({}));
    st.lock().unwrap().codex = Some(conn.clone());

    let mut tick = 0u64;
    while conn.alive.load(Ordering::Relaxed) {
        let listed = tick
            .is_multiple_of(DISCOVER_EVERY)
            .then(|| conn.call("thread/loaded/list", json!({})));
        if let Some(Ok(r)) = listed {
            let loaded: Vec<String> = r["data"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect();
            // A thread its client closed before its first turn was never subscribed to.
            {
                let mut g = st.lock().unwrap();
                let gone: Vec<String> = g
                    .sessions
                    .iter()
                    .filter(|(id, s)| {
                        s.agent == Agent::Codex && !s.subscribed && !loaded.contains(id)
                    })
                    .map(|(id, _)| id.clone())
                    .collect();
                for tid in gone {
                    g.end_session(&tid);
                }
            }
            for tid in &loaded {
                if st.lock().unwrap().sessions.contains_key(tid) {
                    continue;
                }
                if let Ok(r) = conn.call("thread/read", json!({"threadId": tid})) {
                    add_thread(st, &r["thread"]);
                }
            }
        }
        let unsubscribed: Vec<String> = {
            let g = st.lock().unwrap();
            g.sessions
                .iter()
                .filter(|(_, s)| s.agent == Agent::Codex && !s.subscribed)
                .map(|(id, _)| id.clone())
                .collect()
        };
        for tid in unsubscribed {
            subscribe(st, conn, &tid);
        }
        tick += 1;
        thread::sleep(Duration::from_secs(1));
    }
}

fn add_thread(st: &Shared, t: &Value) {
    let Some(tid) = t["id"].as_str() else { return };
    let mut g = st.lock().unwrap();
    if g.sessions.contains_key(tid) {
        return;
    }
    let mut s = Session::new(Agent::Codex);
    s.cwd = t["cwd"].as_str().unwrap_or_default().into();
    s.title = t["name"]
        .as_str()
        .or(t["preview"].as_str())
        .unwrap_or_default()
        .chars()
        .take(60)
        .collect();
    s.status = status_of(&t["status"]).into();
    g.sessions.insert(tid.into(), s);
    g.emit_session(tid);
}

fn subscribe(st: &Shared, conn: &Conn, tid: &str) {
    let Ok(r) = conn.call(
        "thread/resume",
        json!({"threadId": tid, "excludeTurns": true}),
    ) else {
        return;
    };
    // Subscribed mid-turn: learn the running turn's id, which stopping needs.
    let mut turn = None;
    if r["thread"]["status"]["type"] == "active"
        && let Ok(l) = conn.call(
            "thread/turns/list",
            json!({"threadId": tid, "limit": 1, "sortDirection": "desc", "itemsView": "notLoaded"}),
        )
    {
        let t = &l["data"][0];
        if t["status"] == "inProgress" {
            turn = t["id"].as_str().map(str::to_string);
        }
    }
    let mut g = st.lock().unwrap();
    let Some(s) = g.sessions.get_mut(tid) else {
        return;
    };
    s.subscribed = true;
    s.status = status_of(&r["thread"]["status"]).into();
    if turn.is_some() {
        s.turn = turn;
    }
    g.emit_session(tid);
}

fn on_notification(st: &Shared, conn: &Conn, method: &str, p: &Value) {
    let tid = p["threadId"].as_str().unwrap_or_default();
    let mut g = st.lock().unwrap();
    match method {
        "thread/started" => {
            drop(g);
            add_thread(st, &p["thread"]);
        }
        "thread/status/changed" | "turn/started" | "turn/completed" | "thread/name/updated" => {
            let Some(s) = g.sessions.get_mut(tid) else {
                return;
            };
            match method {
                "thread/status/changed" => s.status = status_of(&p["status"]).into(),
                "turn/started" => {
                    s.turn = p["turn"]["id"].as_str().map(str::to_string);
                    s.status = "working".into();
                }
                "turn/completed" => {
                    s.turn = None;
                    s.status = "idle".into();
                }
                _ => {
                    if let Some(name) = p["threadName"].as_str().or(p["name"].as_str()) {
                        s.title = name.into();
                    }
                }
            }
            s.updated = now();
            if method == "turn/completed" {
                g.settle_where("cancelled", |q| q.session_id == tid);
            }
            g.emit_session(tid);
        }
        "item/started" if p["item"]["type"] == "fileChange" => {
            let paths = p["item"]["changes"]
                .as_array()
                .map(|c| {
                    c.iter()
                        .filter_map(|x| x["path"].as_str().map(str::to_string))
                        .collect()
                })
                .unwrap_or_default();
            if let Some(id) = p["item"]["id"].as_str() {
                conn.files.lock().unwrap().insert(id.into(), paths);
            }
        }
        "item/completed" if g.sessions.contains_key(tid) => {
            let list = items(&p["item"]);
            g.emit_items(tid, list);
        }
        "serverRequest/resolved" => {
            let rid = &p["requestId"];
            let hit = g
                .pending
                .iter()
                .find(|(_, q)| matches!(&q.reply, Reply::Codex { rpc_id, .. } if rpc_id == rid))
                .map(|(id, _)| *id);
            if let Some(id) = hit {
                g.settle(id, None, "desktop");
            }
        }
        "thread/closed" | "thread/archived" | "thread/deleted" => g.end_session(tid),
        _ => {}
    }
}

/// Approvals and questions become pending requests; anything else is left to the
/// desktop and CLI clients.
fn on_request(st: &Shared, conn: &Conn, method: &str, msg: &Value) {
    let p = &msg["params"];
    let (tool_name, tool_input) = match method {
        "item/commandExecution/requestApproval" => (
            "Bash",
            json!({"command": p["command"], "cwd": p["cwd"], "reason": p["reason"]}),
        ),
        "item/fileChange/requestApproval" => {
            let files = p["itemId"]
                .as_str()
                .and_then(|i| conn.files.lock().unwrap().get(i).cloned())
                .unwrap_or_default();
            (
                "Edit",
                json!({"file_path": files.join(", "), "files": files, "reason": p["reason"]}),
            )
        }
        "item/permissions/requestApproval" => (
            "Permissions",
            json!({"description": p["reason"], "permissions": p["permissions"]}),
        ),
        "item/tool/requestUserInput" => {
            let questions: Vec<Value> = p["questions"]
                .as_array()
                .map(|qs| {
                    qs.iter()
                        .map(|q| json!({"question": q["question"], "header": q["header"], "multiSelect": false, "options": q["options"].as_array().cloned().unwrap_or_default()}))
                        .collect()
                })
                .unwrap_or_default();
            ("AskUserQuestion", json!({"questions": questions}))
        }
        _ => return,
    };
    let Some(tid) = p["threadId"].as_str() else {
        return;
    };
    let mut g = st.lock().unwrap();
    if !g.sessions.contains_key(tid) {
        return;
    }
    let reply = Reply::Codex {
        rpc_id: msg["id"].clone(),
        method: method.into(),
        params: p.clone(),
    };
    g.add_pending(Pending {
        session_id: tid.into(),
        agent_id: None,
        tool_name: tool_name.into(),
        tool_input,
        created: now(),
        reply,
    });
}

/// The response to an app-server request for a phone's answer.
pub fn result_for(method: &str, params: &Value, answer: &Answer) -> Value {
    match (method, answer) {
        ("item/tool/requestUserInput", Answer::Answers(chosen)) => {
            let mut out = Map::new();
            for q in params["questions"].as_array().into_iter().flatten() {
                let (Some(id), Some(text)) = (q["id"].as_str(), q["question"].as_str()) else {
                    continue;
                };
                if let Some(label) = chosen.get(text).and_then(Value::as_str) {
                    out.insert(id.into(), json!({"answers": [label]}));
                }
            }
            json!({"answers": out})
        }
        ("item/tool/requestUserInput", _) => json!({"answers": {}}),
        ("item/permissions/requestApproval", Answer::Allow) => {
            json!({"permissions": params["permissions"], "scope": "turn"})
        }
        ("item/permissions/requestApproval", _) => json!({"permissions": {}}),
        (_, Answer::Allow) => json!({"decision": "accept"}),
        _ => json!({"decision": "decline"}),
    }
}

/// Chat items of a Codex thread item, in the shape `claude::items` uses.
pub fn items(item: &Value) -> Vec<Value> {
    let id = item["id"].as_str().unwrap_or_default();
    let tool = |name: &str, summary: String| {
        vec![json!({"role": "tool", "name": name, "summary": summary, "uuid": id})]
    };
    match item["type"].as_str() {
        Some("userMessage") => {
            let text: Vec<&str> = item["content"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|c| c["type"] == "text")
                .filter_map(|c| c["text"].as_str())
                .collect();
            if text.is_empty() {
                vec![]
            } else {
                vec![json!({"role": "user", "text": text.join("\n"), "uuid": id})]
            }
        }
        Some("agentMessage") => match item["text"].as_str() {
            Some(t) if !t.is_empty() => vec![json!({"role": "assistant", "text": t, "uuid": id})],
            _ => vec![],
        },
        Some("plan") => vec![json!({"role": "assistant", "text": item["text"], "uuid": id})],
        Some("commandExecution") => tool(
            "Bash",
            claude::summary(&json!({"command": item["command"]})),
        ),
        Some("fileChange") => {
            let paths: Vec<&str> = item["changes"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|c| c["path"].as_str())
                .collect();
            tool("Edit", paths.join(", "))
        }
        Some("mcpToolCall") => tool(
            item["tool"].as_str().unwrap_or("mcp"),
            claude::summary(&item["arguments"]),
        ),
        Some("dynamicToolCall") => tool(
            item["tool"].as_str().unwrap_or("tool"),
            claude::summary(&item["arguments"]),
        ),
        Some("webSearch") => tool(
            "WebSearch",
            item["query"].as_str().unwrap_or_default().into(),
        ),
        _ => vec![],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_map_to_codex_results() {
        let params = json!({"questions": [{"id": "q1", "question": "Which?"}]});
        let mut m = Map::new();
        m.insert("Which?".into(), "B".into());
        assert_eq!(
            result_for("item/tool/requestUserInput", &params, &Answer::Answers(m)),
            json!({"answers": {"q1": {"answers": ["B"]}}})
        );
        assert_eq!(
            result_for(
                "item/commandExecution/requestApproval",
                &json!({}),
                &Answer::Allow
            ),
            json!({"decision": "accept"})
        );
        assert_eq!(
            result_for(
                "item/fileChange/requestApproval",
                &json!({}),
                &Answer::Deny("no".into())
            ),
            json!({"decision": "decline"})
        );
        let perm = json!({"permissions": {"network": {"enabled": true}}});
        assert_eq!(
            result_for("item/permissions/requestApproval", &perm, &Answer::Allow),
            json!({"permissions": {"network": {"enabled": true}}, "scope": "turn"})
        );
    }

    #[test]
    fn thread_items_become_chat_items() {
        let user = json!({"type": "userMessage", "id": "u", "content": [{"type": "text", "text": "hi"}, {"type": "image", "url": "x"}]});
        assert_eq!(
            items(&user),
            vec![json!({"role": "user", "text": "hi", "uuid": "u"})]
        );
        let cmd = json!({"type": "commandExecution", "id": "c", "command": "ls -la"});
        assert_eq!(
            items(&cmd),
            vec![json!({"role": "tool", "name": "Bash", "summary": "ls -la", "uuid": "c"})]
        );
        let fc =
            json!({"type": "fileChange", "id": "f", "changes": [{"path": "/a"}, {"path": "/b"}]});
        assert_eq!(items(&fc)[0]["summary"], "/a, /b");
        assert!(items(&json!({"type": "reasoning", "id": "r"})).is_empty());
        assert!(items(&json!({"type": "agentMessage", "id": "a", "text": ""})).is_empty());
    }
}
