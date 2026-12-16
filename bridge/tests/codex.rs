//! The Codex adapter against a scripted stand-in for the Codex app-server.
use oarlo::{daemon, ipc};
use serde_json::{Value, json};
use std::{
    os::unix::net::{UnixListener, UnixStream},
    path::{Path, PathBuf},
    sync::mpsc,
    thread,
    time::Duration,
};
use tungstenite::Message;

fn send(ws: &mut tungstenite::WebSocket<UnixStream>, v: Value) {
    ws.send(Message::text(v.to_string())).unwrap();
}

/// Plays the app-server for one connection; reports what the bridge sent back.
fn fake_codex(listener: UnixListener, seen: mpsc::Sender<Value>) {
    let (stream, _) = listener.accept().unwrap();
    let mut ws = tungstenite::accept(stream).unwrap();
    let thread =
        json!({"id": "t1", "cwd": "/work", "name": "Thread one", "status": {"type": "idle"}});
    loop {
        let Ok(Message::Text(t)) = ws.read() else {
            return;
        };
        let m: Value = serde_json::from_str(t.as_str()).unwrap();
        let id = m["id"].clone();
        match m["method"].as_str() {
            Some("initialize") => send(&mut ws, json!({"id": id, "result": {}})),
            Some("thread/loaded/list") => {
                send(&mut ws, json!({"id": id, "result": {"data": ["t1"]}}))
            }
            Some("thread/read") => send(&mut ws, json!({"id": id, "result": {"thread": thread}})),
            Some("thread/resume") => send(&mut ws, json!({"id": id, "result": {"thread": thread}})),
            Some("thread/turns/list") => send(
                &mut ws,
                json!({"id": id, "result": {"data": [{"id": "turn1", "status": "completed", "items": [
                {"type": "userMessage", "id": "u1", "content": [{"type": "text", "text": "hi"}]},
                {"type": "agentMessage", "id": "a1", "text": "hello"}]}]}}),
            ),
            Some("turn/start") => {
                seen.send(m.clone()).unwrap();
                send(
                    &mut ws,
                    json!({"id": id, "result": {"turn": {"id": "turn2"}}}),
                );
                send(
                    &mut ws,
                    json!({"method": "turn/started", "params": {"threadId": "t1", "turn": {"id": "turn2"}}}),
                );
                send(
                    &mut ws,
                    json!({"method": "item/completed", "params": {"threadId": "t1", "turnId": "turn2", "item": {"type": "userMessage", "id": "u2", "content": [{"type": "text", "text": "run ls"}]}}}),
                );
                send(
                    &mut ws,
                    json!({"id": 99, "method": "item/commandExecution/requestApproval", "params": {"threadId": "t1", "turnId": "turn2", "itemId": "c1", "command": "ls", "cwd": "/work"}}),
                );
            }
            Some("turn/interrupt") => {
                seen.send(m.clone()).unwrap();
                send(&mut ws, json!({"id": id, "result": {}}));
                // The open question was answered on the desktop.
                send(
                    &mut ws,
                    json!({"method": "serverRequest/resolved", "params": {"threadId": "t1", "requestId": 100}}),
                );
            }
            Some(_) => {}
            // A response: the bridge answering request 99.
            None if id == 99 => {
                seen.send(m.clone()).unwrap();
                send(
                    &mut ws,
                    json!({"method": "serverRequest/resolved", "params": {"threadId": "t1", "requestId": 99}}),
                );
                // A second request that the desktop answers.
                send(
                    &mut ws,
                    json!({"id": 100, "method": "item/tool/requestUserInput", "params": {"threadId": "t1", "turnId": "turn2", "itemId": "q", "isBlocking": true,
                    "questions": [{"id": "q1", "header": "Pick", "question": "Which?", "options": [{"label": "A", "description": ""}]}]}}),
                );
            }
            None => {}
        }
    }
}

fn wait_for<T>(what: &str, mut f: impl FnMut() -> Option<T>) -> T {
    for _ in 0..300 {
        if let Some(v) = f() {
            return v;
        }
        thread::sleep(Duration::from_millis(20));
    }
    panic!("timed out waiting for {what}");
}

fn req(sock: &Path, v: Value) -> Value {
    ipc::request(sock, &v).unwrap()
}

fn start(dir: &Path) -> (PathBuf, mpsc::Receiver<Value>) {
    let csock = dir.join("codex.sock");
    let listener = UnixListener::bind(&csock).unwrap();
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || fake_codex(listener, tx));
    let sock = dir.join("bridge.sock");
    let s = sock.clone();
    thread::spawn(move || {
        daemon::serve(
            &s,
            daemon::Options {
                codex_sock: Some(csock),
                listen: vec![],
                auto_listen: false,
            },
        )
        .unwrap()
    });
    (sock, rx)
}

#[test]
fn codex_threads_messages_and_approvals() {
    let dir = tempfile::tempdir().unwrap();
    let (sock, seen) = start(dir.path());

    // The loaded thread shows up, subscribed.
    let s = wait_for("the thread", || {
        let s = UnixStream::connect(&sock)
            .ok()
            .map(|_| req(&sock, json!({"op": "sessions"})))?;
        s["sessions"]
            .as_array()?
            .iter()
            .find(|s| s["can_send"] == true)
            .cloned()
    });
    assert_eq!(
        (
            s["session_id"].as_str(),
            s["agent"].as_str(),
            s["title"].as_str()
        ),
        (Some("t1"), Some("codex"), Some("Thread one"))
    );

    let h = req(&sock, json!({"op": "history", "session": "t1"}));
    assert_eq!(
        h["items"],
        json!([{"role": "user", "text": "hi", "uuid": "u1"}, {"role": "assistant", "text": "hello", "uuid": "a1"}])
    );

    // Sending starts a turn; its approval request reaches the bridge.
    assert_eq!(
        req(
            &sock,
            json!({"op": "send", "session": "t1", "text": "run ls"})
        )["via"],
        "codex"
    );
    let start = seen.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(start["params"]["input"][0]["text"], "run ls");
    let p = wait_for("the approval", || {
        req(&sock, json!({"op": "pending"}))["pending"]
            .as_array()?
            .first()
            .cloned()
    });
    assert_eq!(
        (
            p["kind"].as_str(),
            p["tool_name"].as_str(),
            p["tool_input"]["command"].as_str()
        ),
        (Some("permission"), Some("Bash"), Some("ls"))
    );
    let s = &req(&sock, json!({"op": "sessions"}))["sessions"][0];
    assert_eq!(
        (s["status"].as_str(), s["can_stop"].as_bool()),
        (Some("waiting"), Some(true))
    );

    assert_eq!(
        req(
            &sock,
            json!({"op": "answer", "id": p["id"], "answer": {"allow": true}})
        )["ok"],
        true
    );
    let answer = seen.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(answer, json!({"id": 99, "result": {"decision": "accept"}}));

    // The next request is a question.
    let q = wait_for("the question", || {
        req(&sock, json!({"op": "pending"}))["pending"]
            .as_array()?
            .iter()
            .find(|p| p["kind"] == "question")
            .cloned()
    });
    assert_eq!(q["tool_input"]["questions"][0]["question"], "Which?");

    // Stopping interrupts the running turn.
    assert_eq!(
        req(&sock, json!({"op": "stop", "session": "t1"}))["ok"],
        true
    );
    let interrupt = seen.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(
        interrupt["params"],
        json!({"threadId": "t1", "turnId": "turn2"})
    );
    // The desktop answered the question, so it is gone.
    wait_for("the question to clear", || {
        req(&sock, json!({"op": "pending"}))["pending"]
            .as_array()?
            .is_empty()
            .then_some(())
    });
}
