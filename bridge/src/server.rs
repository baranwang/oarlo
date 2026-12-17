//! The devices' connection: a WebSocket server on localhost and this host's local and
//! private-network addresses (never 0.0.0.0), rebound as addresses come and go.
//!
//! Protocol, one JSON message per text frame:
//! 1. The host sends `{"type":"hello","nonce":hn,"host":{"id","version"}}`.
//! 2. A new device pairs: `{"rid":n,"op":"pair","code":"123456","device":{"id","name"}}`,
//!    answered `{"rid":n,"token":...,"host":{...}}` or `{"rid":n,"code":"bad_code",...}`.
//!    It then authenticates on a new connection.
//! 3. A paired device authenticates without sending its credential:
//!    `{"op":"auth","device":id,"name":...,"nonce":dn,"proof":HMAC(token,"oarlo-device:"+hn)}`.
//!    The host answers `{"type":"authed","proof":HMAC(token,"oarlo-host:"+dn),"host":{...}}`,
//!    the proof that it is the host the device paired with, or
//!    `{"type":"error","code":"revoked"|"denied"}` and closes.
//! 4. Authenticated, the device gets the sessions and open requests as events, then every
//!    event (`session`, `session_end`, `message`, `pending`, `resolved`, and `host` when
//!    the routes change), and sends `{"rid":n,"op":...}` with the ops of `daemon::dispatch`;
//!    replies carry the same `rid`. A revoked device gets
//!    `{"type":"error","code":"revoked"}` and is disconnected.
use crate::{daemon, host, setup, ws};
use serde_json::{Value, json};
use std::{
    net::{SocketAddr, TcpListener, TcpStream},
    path::Path,
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc,
    },
    thread,
    time::Duration,
};

const RESCAN: Duration = Duration::from_secs(30);

/// What paired devices are told about this host.
pub fn info(st: &daemon::Shared) -> Value {
    let (home, codex, bound) = {
        let g = st.lock().unwrap();
        (g.home.clone(), g.codex.is_some(), g.bound.clone())
    };
    let mut agents = vec![];
    if host::on_path("claude") || setup::bin_link().is_ok_and(|l| l.exists()) {
        agents.push("claude");
    }
    if codex || host::on_path("codex") {
        agents.push("codex");
    }
    json!({
        "id": host::id(&home),
        "name": host::name(&home),
        "kind": host::kind(),
        "system": host::system(),
        "version": env!("CARGO_PKG_VERSION"),
        "agents": agents,
        "routes": host::routes(&home, &bound),
    })
}

/// Listens on `fixed`, or with `auto` on `host::listen_addrs` for the configured port,
/// rescanned as addresses and the port change; devices hear of new routes as a `host` event.
/// A listener whose address is no longer wanted stops.
pub fn serve(st: daemon::Shared, fixed: Vec<SocketAddr>, auto: bool) {
    thread::spawn(move || {
        loop {
            let home = st.lock().unwrap().home.clone();
            let port = host::port(&home);
            let want = if auto {
                host::listen_addrs(port)
            } else {
                fixed.clone()
            };
            let mut changed = {
                let mut g = st.lock().unwrap();
                let before = g.bound.len();
                g.bound.retain(|a| want.contains(a));
                g.bound.len() != before
            };
            let mut port_error = None;
            for addr in want {
                if st.lock().unwrap().bound.contains(&addr) {
                    continue;
                }
                match TcpListener::bind(addr).and_then(|l| l.set_nonblocking(true).map(|()| l)) {
                    Ok(l) => {
                        eprintln!("oarlo: devices can connect on ws://{addr}");
                        st.lock().unwrap().bound.push(addr);
                        changed = true;
                        let st = st.clone();
                        thread::spawn(move || listen(&st, &l, addr));
                    }
                    Err(e) => {
                        if addr.ip().is_loopback() && e.kind() == std::io::ErrorKind::AddrInUse {
                            port_error = Some(addr.port());
                        }
                        eprintln!("oarlo: cannot listen on {addr}: {e}");
                    }
                }
            }
            st.lock().unwrap().port_error = port_error;
            if changed {
                let host = info(&st);
                st.lock()
                    .unwrap()
                    .emit(json!({"type": "host", "host": host}));
            }
            if !auto {
                return;
            }
            // Every RESCAN, or at once when asked (a new port, a route changed).
            for _ in 0..RESCAN.as_secs() {
                if std::mem::take(&mut st.lock().unwrap().rescan) {
                    break;
                }
                thread::sleep(Duration::from_secs(1));
            }
        }
    });
}

fn listen(st: &daemon::Shared, l: &TcpListener, addr: SocketAddr) {
    while st.lock().unwrap().bound.contains(&addr) {
        match l.accept() {
            Ok((stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let st = st.clone();
                thread::spawn(move || connection(&st, stream));
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(150))
            }
            Err(_) => thread::sleep(Duration::from_millis(500)),
        }
    }
}

static CONN: AtomicU64 = AtomicU64::new(1);

/// The route a connection came in on: the tunnel when it arrives on localhost and a tunnel
/// runs (cloudflared connects from this host), else the address it reached.
fn route_of(st: &daemon::Shared, local: Option<SocketAddr>) -> String {
    let Some(a) = local else { return String::new() };
    let home = st.lock().unwrap().home.clone();
    if a.ip().is_loopback()
        && let Some(t) = crate::tunnel::route(&home)
    {
        return t["url"].as_str().unwrap_or_default().to_string();
    }
    format!("ws://{a}")
}

fn connection(st: &daemon::Shared, stream: TcpStream) {
    let local = stream.local_addr().ok();
    let Ok(mut socket) = tungstenite::accept(stream) else {
        return;
    };
    if socket.get_mut().set_read_timeout(Some(ws::POLL)).is_err() {
        return;
    }
    let conn = CONN.fetch_add(1, Ordering::Relaxed);
    let nonce = host::random_hex(16);
    let home = st.lock().unwrap().home.clone();
    let (tx, rx) = mpsc::channel::<Value>();
    let _ = tx.send(json!({"type": "hello", "nonce": nonce,
        "host": {"id": host::id(&home), "version": env!("CARGO_PKG_VERSION")}}));
    if !host::service_on(&home) {
        let _ = tx.send(json!({"type": "error", "code": "service_off", "close": true}));
    }
    let mut device: Option<(String, String)> = None;
    let _ = ws::pump(&mut socket, &rx, |text| {
        let Ok(req) = serde_json::from_str::<Value>(text) else {
            return;
        };
        let mut reply = match (&device, req["op"].as_str()) {
            (None, Some("pair")) => pair(st, &home, &req),
            (None, Some("auth")) => {
                match authenticate(&home, &nonce, &req) {
                    Ok((id, proof)) => {
                        let _ =
                            tx.send(json!({"type": "authed", "proof": proof, "host": info(st)}));
                        let route = route_of(st, local);
                        let name = device_name(&home, &id);
                        attach(st, conn, &id, &name, &route, &tx);
                        crate::activity::log(
                            &home,
                            &id,
                            &name,
                            "connected",
                            "",
                            &route_label(st, &route),
                        );
                        device = Some((id, name));
                    }
                    Err(code) => {
                        let _ = tx.send(json!({"type": "error", "code": code, "close": true}));
                    }
                }
                return;
            }
            (None, _) => json!({"error": "this device is not paired", "code": "unauthorized"}),
            (Some((id, name)), _) => {
                let audit = audit(st, &req);
                let reply = daemon::dispatch(st, &req);
                if let Some((action, session, detail)) = audit
                    && reply["error"].is_null()
                {
                    crate::activity::log(&home, id, name, action, &session, &detail);
                }
                reply
            }
        };
        if !req["rid"].is_null() {
            reply["rid"] = req["rid"].clone();
            let _ = tx.send(reply);
        }
    });
    st.lock().unwrap().links.retain(|l| l.conn != conn);
    if let Some((id, name)) = &device {
        crate::activity::log(&home, id, name, "disconnected", "", "");
    }
}

fn device_name(home: &Path, id: &str) -> String {
    host::devices(home)
        .into_iter()
        .find(|d| d["id"] == id)
        .and_then(|d| d["name"].as_str().map(str::to_string))
        .unwrap_or_default()
}

/// "Local network", "Tailscale", "Cloudflare" for a route's url.
pub fn route_label(st: &daemon::Shared, url: &str) -> String {
    let (home, bound) = {
        let g = st.lock().unwrap();
        (g.home.clone(), g.bound.clone())
    };
    host::route_list(&home, &bound)
        .into_iter()
        .find(|r| r["url"] == url)
        .map(|r| {
            r["label"]
                .as_str()
                .filter(|l| *l != "This computer")
                .unwrap_or(match r["type"].as_str() {
                    Some("private") => "private",
                    Some("tunnel") => "tunnel",
                    Some("public") => "public",
                    _ => "lan",
                })
                .to_string()
        })
        .unwrap_or_default()
}

/// What a device's request does, for the activity log: action, session title, details.
fn audit(st: &daemon::Shared, req: &Value) -> Option<(&'static str, String, String)> {
    let g = st.lock().unwrap();
    let title = |sid: &str| {
        g.sessions
            .get(sid)
            .map(|s| s.title.clone())
            .unwrap_or_default()
    };
    let session_of = |key: &str| {
        g.sessions
            .keys()
            .find(|k| k.starts_with(key))
            .map(|k| title(k))
            .unwrap_or_default()
    };
    match req["op"].as_str()? {
        "answer" => {
            let p = g.pending.get(&req["id"].as_u64()?)?;
            let a = &req["answer"];
            let action = if a["allow"] == true {
                "allowed"
            } else if a["answers"].is_object() {
                "answered"
            } else {
                "denied"
            };
            let detail = format!(
                "{} · {}",
                p.tool_name,
                crate::claude::summary(&p.tool_input)
            );
            Some((action, title(&p.session_id), detail))
        }
        "send" => Some(("sent", session_of(req["session"].as_str()?), String::new())),
        "stop" => Some((
            "stopped",
            session_of(req["session"].as_str()?),
            String::new(),
        )),
        _ => None,
    }
}

fn pair(st: &daemon::Shared, home: &Path, req: &Value) -> Value {
    let (Some(id), Some(code)) = (req["device"]["id"].as_str(), req["code"].as_str()) else {
        return json!({"error": "a pairing code and a device id are required", "code": "bad_request"});
    };
    if !(8..=64).contains(&id.len()) {
        return json!({"error": "the device id is not valid", "code": "bad_request"});
    }
    if !st.lock().unwrap().codes.redeem(code) {
        return json!({"error": "the pairing code is invalid or has expired", "code": "bad_code"});
    }
    let name: String = req["device"]["name"]
        .as_str()
        .unwrap_or("Device")
        .chars()
        .take(64)
        .collect();
    match host::add_device(home, id, &name) {
        Ok(token) => json!({"ok": true, "token": token, "host": info(st)}),
        Err(e) => json!({"error": format!("cannot save the device: {e}"), "code": "internal"}),
    }
}

/// Checks a device's proof; returns its id and the host's proof, or an error code.
fn authenticate(home: &Path, nonce: &str, req: &Value) -> Result<(String, String), &'static str> {
    let (Some(id), Some(theirs), Some(proof)) = (
        req["device"].as_str(),
        req["nonce"].as_str(),
        req["proof"].as_str(),
    ) else {
        return Err("denied");
    };
    let Some(token) = host::device_token(home, id) else {
        return Err("revoked");
    };
    if theirs.len() < 16 || !host::proof_ok(&token, "device", nonce, proof) {
        return Err("denied");
    }
    host::touch_device(home, id, req["name"].as_str());
    Ok((id.to_string(), host::proof(&token, "host", theirs)))
}

/// Starts streaming events to an authenticated device.
fn attach(
    st: &daemon::Shared,
    conn: u64,
    device: &str,
    name: &str,
    route: &str,
    tx: &mpsc::Sender<Value>,
) {
    let rx = daemon::subscribe(st);
    st.lock().unwrap().links.push(daemon::Link {
        conn,
        device: device.to_string(),
        name: name.to_string(),
        route: route.to_string(),
        since: daemon::now(),
        tx: tx.clone(),
    });
    let fwd = tx.clone();
    thread::spawn(move || {
        for ev in rx {
            if fwd.send(ev).is_err() {
                break;
            }
        }
    });
}
