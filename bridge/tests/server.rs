//! The device server: pairing with a code, mutual proof of the credential, the
//! snapshot and live events, requests with `rid`, local-only ops, and revoking.
use oarlo::{daemon, hook, host, ipc};
use serde_json::{Value, json};
use std::{
    net::{TcpListener, TcpStream},
    os::unix::net::UnixStream,
    path::Path,
    thread,
    time::Duration,
};
use tungstenite::{Message, WebSocket, connect, stream::MaybeTlsStream};

type Ws = WebSocket<MaybeTlsStream<TcpStream>>;

fn free_port() -> u16 {
    TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port()
}

fn next(ws: &mut Ws) -> Value {
    loop {
        match ws.read() {
            Ok(Message::Text(t)) => return serde_json::from_str(t.as_str()).unwrap(),
            Ok(Message::Close(_)) | Err(_) => return json!({"type": "closed"}),
            _ => {}
        }
    }
}

fn until(ws: &mut Ws, f: impl Fn(&Value) -> bool) -> Value {
    loop {
        let v = next(ws);
        if f(&v) || v["type"] == "closed" {
            return v;
        }
    }
}

fn send(ws: &mut Ws, v: Value) {
    ws.send(Message::text(v.to_string())).unwrap();
}

/// Connects and authenticates as `device`; returns the socket and the host's answer.
fn auth(url: &str, device: &str, token: &str) -> (Ws, Value) {
    let (mut ws, _) = connect(url).unwrap();
    let hello = next(&mut ws);
    assert_eq!(hello["type"], "hello");
    assert!(
        hello["host"]["name"].is_null(),
        "nothing about the host before auth"
    );
    let nonce = hello["nonce"].as_str().unwrap();
    let mine = "d".repeat(16);
    send(
        &mut ws,
        json!({"op": "auth", "device": device, "name": "Test phone", "nonce": mine,
               "proof": host::proof(token, "device", nonce)}),
    );
    let answer = next(&mut ws);
    if answer["type"] == "authed" {
        assert!(host::proof_ok(
            token,
            "host",
            &mine,
            answer["proof"].as_str().unwrap()
        ));
    }
    (ws, answer)
}

fn local(sock: &Path, req: Value) -> Value {
    ipc::request(sock, &req).unwrap()
}

#[test]
fn device_server() {
    let dir = tempfile::tempdir().unwrap();
    let sock = dir.path().join("bridge.sock");
    let port = free_port();
    let s = sock.clone();
    let listen = vec![format!("127.0.0.1:{port}").parse().unwrap()];
    thread::spawn(move || {
        let opts = daemon::Options {
            codex_sock: None,
            listen,
            auto_listen: false,
        };
        daemon::serve(&s, opts).unwrap()
    });
    let url = format!("ws://127.0.0.1:{port}");
    for _ in 0..200 {
        if UnixStream::connect(&sock).is_ok() && TcpStream::connect(("127.0.0.1", port)).is_ok() {
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    let ev = json!({"session_id": "s1", "hook_event_name": "SessionStart", "cwd": "/p/app", "transcript_path": "/nope"});
    hook::forward(&sock, &ev, None).unwrap();

    // The pairing code and its link, from the control socket.
    let p = local(&sock, json!({"op": "pair_code"}));
    let code = p["code"].as_str().unwrap().to_string();
    let link = p["link"].as_str().unwrap();
    assert!(
        link.starts_with("oarlo://pair?h=") && link.contains(&format!("&c={code}")),
        "{link}"
    );
    assert!(
        link.contains(&format!("&r=ws%3A%2F%2F127.0.0.1%3A{port}")),
        "{link}"
    );

    // A request before pairing, a wrong code, then the right one.
    let (mut ws, _) = connect(&url).unwrap();
    let hello = next(&mut ws);
    send(&mut ws, json!({"rid": 1, "op": "sessions"}));
    assert_eq!(next(&mut ws)["code"], "unauthorized");
    let device = json!({"id": "device-0001", "name": "Test phone"});
    send(
        &mut ws,
        json!({"rid": 2, "op": "pair", "code": "000000x", "device": device}),
    );
    assert_eq!(next(&mut ws)["code"], "bad_code");
    send(
        &mut ws,
        json!({"rid": 3, "op": "pair", "code": code, "device": device}),
    );
    let paired = next(&mut ws);
    let token = paired["token"].as_str().expect("a credential").to_string();
    assert_eq!(paired["host"]["id"], hello["host"]["id"]);
    assert_eq!(paired["host"]["routes"][0]["url"], url);
    send(
        &mut ws,
        json!({"rid": 4, "op": "pair", "code": code, "device": device}),
    );
    assert_eq!(next(&mut ws)["code"], "bad_code", "a code works once");
    drop(ws);

    // A wrong credential is refused; an unknown device is told it is not accepted.
    let (_, a) = auth(&url, "device-0001", "not-the-token");
    assert_eq!(
        (a["type"].as_str(), a["code"].as_str()),
        (Some("error"), Some("denied"))
    );
    let (_, a) = auth(&url, "device-9999", &token);
    assert_eq!(a["code"], "revoked");

    // Authenticated: the snapshot, a request, a live event.
    let (mut ws, a) = auth(&url, "device-0001", &token);
    assert_eq!(a["type"], "authed");
    assert_eq!(a["host"]["id"], hello["host"]["id"]);
    let first = next(&mut ws);
    assert_eq!(
        (first["type"].as_str(), first["session"]["title"].as_str()),
        (Some("session"), Some("app"))
    );
    send(&mut ws, json!({"rid": 7, "op": "sessions"}));
    assert_eq!(
        until(&mut ws, |v| v["rid"] == 7)["sessions"][0]["session_id"],
        "s1"
    );
    send(
        &mut ws,
        json!({"rid": 8, "op": "revoke", "device": "device-0001"}),
    );
    assert_eq!(
        until(&mut ws, |v| v["rid"] == 8)["error"],
        "unknown op",
        "devices cannot revoke"
    );
    let prompt = json!({"session_id": "s1", "hook_event_name": "UserPromptSubmit", "prompt": "hi"});
    hook::forward(&sock, &prompt, None).unwrap();
    let ev = until(&mut ws, |v| {
        v["type"] == "session" && v["session"]["status"] == "working"
    });
    assert_eq!(ev["session"]["session_id"], "s1");

    // A request answered from the device is in the host's activity log, with the tool.
    let s2 = sock.clone();
    let waiting = thread::spawn(move || {
        let ev = json!({"session_id": "s1", "hook_event_name": "PermissionRequest", "tool_name": "Bash",
                        "tool_input": {"command": "npm test"}, "cwd": "/p/app", "transcript_path": "/nope"});
        hook::forward(&s2, &ev, None)
    });
    let pending = until(&mut ws, |v| v["type"] == "pending");
    let id = pending["request"]["id"].clone();
    send(
        &mut ws,
        json!({"rid": 9, "op": "answer", "id": id, "answer": {"allow": true}}),
    );
    assert!(until(&mut ws, |v| v["rid"] == 9)["error"].is_null());
    waiting.join().unwrap().unwrap();
    let log = local(&sock, json!({"op": "activity", "action": "allowed"}));
    assert_eq!(log["activity"][0]["detail"], "Bash · npm test");
    assert_eq!(log["activity"][0]["device_name"], "Test phone");

    // The host sees the device; a new route reaches it; revoking disconnects it.
    assert_eq!(local(&sock, json!({"op": "status"}))["devices"], 1);
    let d = &local(&sock, json!({"op": "devices"}))["devices"][0];
    assert_eq!(
        (d["name"].as_str(), d["online"].as_bool()),
        (Some("Test phone"), Some(true))
    );
    assert!(d["token"].is_null(), "credentials never leave the host");
    let insecure = local(
        &sock,
        json!({"op": "route_add", "url": "ws://insecure.example.com"}),
    );
    assert!(insecure["error"].is_string());
    local(
        &sock,
        json!({"op": "route_add", "url": "wss://oarlo.example.com"}),
    );
    let h = until(&mut ws, |v| v["type"] == "host");
    assert!(
        h["host"]["routes"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["type"] == "tunnel")
    );
    let revoked = local(&sock, json!({"op": "revoke", "device": "device-0"}));
    assert_eq!(revoked["device"], "device-0001");
    let gone = until(&mut ws, |v| v["type"] == "error");
    assert_eq!(gone["code"], "revoked");
    let (_, a) = auth(&url, "device-0001", &token);
    assert_eq!(a["code"], "revoked");
    assert_eq!(local(&sock, json!({"op": "status"}))["devices"], 0);

    // A route turned off on the host leaves the devices' list.
    let (mut ws, _) = {
        let code = local(&sock, json!({"op": "pair_code"}))["code"]
            .as_str()
            .unwrap()
            .to_string();
        let (mut p, _) = connect(&url).unwrap();
        next(&mut p);
        send(
            &mut p,
            json!({"rid": 1, "op": "pair", "code": code, "device": device}),
        );
        let token = next(&mut p)["token"].as_str().unwrap().to_string();
        let (ws, a) = auth(&url, "device-0001", &token);
        assert_eq!(a["type"], "authed");
        (ws, token)
    };
    local(
        &sock,
        json!({"op": "route_set", "url": "wss://oarlo.example.com", "off": true}),
    );
    let h = until(&mut ws, |v| v["type"] == "host");
    assert!(
        h["host"]["routes"]
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["type"] != "tunnel")
    );
    let routes = local(&sock, json!({"op": "routes"}));
    let tunnel = routes["routes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["type"] == "tunnel")
        .cloned()
        .unwrap();
    assert_eq!(tunnel["state"], "off");

    // The host's log has the device's connections and nothing it said.
    let log = local(&sock, json!({"op": "activity"}));
    let actions: Vec<&str> = log["activity"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|e| e["action"].as_str())
        .collect();
    assert!(
        actions.contains(&"connected") && actions.contains(&"disconnected"),
        "{actions:?}"
    );

    // Turning the service off disconnects devices and refuses new connections.
    local(&sock, json!({"op": "service_set", "on": false}));
    assert_eq!(
        until(&mut ws, |v| v["type"] == "error")["code"],
        "service_off"
    );
    let (mut ws, _) = connect(&url).unwrap();
    next(&mut ws);
    assert_eq!(next(&mut ws)["code"], "service_off");
    local(&sock, json!({"op": "service_set", "on": true}));
    assert_eq!(local(&sock, json!({"op": "status"}))["service"], true);
}
