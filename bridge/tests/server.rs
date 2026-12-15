//! The phone's WebSocket server: token check, snapshot, requests with `rid`, live events.
use oarlo_bridge::{daemon, hook};
use serde_json::{Value, json};
use std::{fs, net::TcpListener, os::unix::net::UnixStream, thread, time::Duration};
use tungstenite::{Message, connect};

fn free_port() -> u16 {
    TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port()
}

#[test]
fn phone_server() {
    let dir = tempfile::tempdir().unwrap();
    let sock = dir.path().join("bridge.sock");
    let port = free_port();
    let s = sock.clone();
    let listen = vec![format!("127.0.0.1:{port}").parse().unwrap()];
    thread::spawn(move || {
        daemon::serve(
            &s,
            daemon::Options {
                codex_sock: None,
                listen,
            },
        )
        .unwrap()
    });
    for _ in 0..200 {
        if UnixStream::connect(&sock).is_ok() && dir.path().join("token").exists() {
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    thread::sleep(Duration::from_millis(100));
    let ev = json!({"session_id": "s1", "hook_event_name": "SessionStart", "cwd": "/p/app", "transcript_path": "/nope"});
    hook::forward(&sock, &ev, None).unwrap();

    assert!(connect(format!("ws://127.0.0.1:{port}/?token=wrong")).is_err());
    assert!(connect(format!("ws://127.0.0.1:{port}/")).is_err());

    let token = fs::read_to_string(dir.path().join("token")).unwrap();
    let (mut ws, _) = connect(format!("ws://127.0.0.1:{port}/?token={token}")).unwrap();
    let mut next = || -> Value {
        match ws.read().unwrap() {
            Message::Text(t) => serde_json::from_str(t.as_str()).unwrap(),
            other => panic!("unexpected {other:?}"),
        }
    };
    // The snapshot: the session that already exists, titled after its folder.
    let first = next();
    assert_eq!(
        (first["type"].as_str(), first["session"]["title"].as_str()),
        (Some("session"), Some("app"))
    );

    ws.send(Message::text(
        json!({"rid": 7, "op": "sessions"}).to_string(),
    ))
    .unwrap();
    let reply: Value = loop {
        let Message::Text(t) = ws.read().unwrap() else {
            continue;
        };
        let v: Value = serde_json::from_str(t.as_str()).unwrap();
        if v["rid"] == 7 {
            break v;
        }
    };
    assert_eq!(reply["sessions"][0]["session_id"], "s1");

    // A live event.
    hook::forward(
        &sock,
        &json!({"session_id": "s1", "hook_event_name": "UserPromptSubmit", "prompt": "hi"}),
        None,
    )
    .unwrap();
    let ev: Value = loop {
        let Message::Text(t) = ws.read().unwrap() else {
            continue;
        };
        let v: Value = serde_json::from_str(t.as_str()).unwrap();
        if v["type"] == "session" && v["session"]["status"] == "working" {
            break v;
        }
    };
    assert_eq!(ev["session"]["session_id"], "s1");
}
