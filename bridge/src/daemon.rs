//! The bridge daemon: one list of sessions across agents (Claude Code through its hooks
//! and the Oarlo plugin, Codex through its app-server), the permission requests,
//! questions and plans they wait on, and a stream of everything for subscribers.
//!
//! Files under the bridge home (the socket's folder):
//! - `sessions.json`: the Claude sessions, so a restart keeps them
//! - `sessions/<id>/plugin`: heartbeat written by the Oarlo plugin inside that session
//! - `sessions/<id>/inbox/*.json`: messages and stops for the plugin to deliver
//! - `host.json`, `devices.json`, `routes.json`: this host and its paired devices (see `host`)
use crate::{
    activity,
    claude::{self, Answer},
    codex, host, server, setup, tunnel,
};
use serde_json::{Map, Value, json};
use std::{
    collections::BTreeMap,
    fs,
    io::{self, BufRead, BufReader, ErrorKind, Read, Seek, SeekFrom, Write},
    net::SocketAddr,
    os::unix::{
        fs::{DirBuilderExt, PermissionsExt},
        net::{UnixListener, UnixStream},
    },
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
        mpsc::{self, RecvTimeoutError},
    },
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

/// The plugin writes its heartbeat every 5 s.
const PLUGIN_FRESH: Duration = Duration::from_secs(15);
const TICK: Duration = Duration::from_millis(500);
/// Ticks between checks that a Claude session's process is still alive.
const LIVENESS_EVERY: u64 = 6;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Agent {
    Claude,
    Codex,
}

impl Agent {
    fn name(self) -> &'static str {
        match self {
            Agent::Claude => "claude",
            Agent::Codex => "codex",
        }
    }
}

#[derive(Clone)]
pub struct Session {
    pub agent: Agent,
    pub cwd: String,
    pub title: String,
    pub status: String,
    pub updated: u64,
    // Claude
    pub transcript_path: String,
    pub inbox: Option<String>,
    /// Bytes of the transcript already turned into `message` events.
    pub offset: u64,
    // Codex
    pub turn: Option<String>,
    pub subscribed: bool,
}

impl Session {
    pub fn new(agent: Agent) -> Session {
        Session {
            agent,
            cwd: String::new(),
            title: String::new(),
            status: "idle".into(),
            updated: now(),
            transcript_path: String::new(),
            inbox: None,
            offset: 0,
            turn: None,
            subscribed: false,
        }
    }
}

/// Who is waiting for the answer to a pending request.
pub enum Reply {
    /// A Claude hook process blocked on the other end: `Some` answers it, `None`
    /// releases it with no decision so Claude keeps its own dialog.
    Hook(mpsc::Sender<Option<Answer>>),
    /// A Codex app-server request, answered on the Codex connection.
    Codex {
        rpc_id: Value,
        method: String,
        params: Value,
    },
}

pub struct Pending {
    pub session_id: String,
    pub agent_id: Option<String>,
    pub tool_name: String,
    pub tool_input: Value,
    pub created: u64,
    pub reply: Reply,
}

pub struct State {
    pub home: PathBuf,
    pub sessions: BTreeMap<String, Session>,
    pub pending: BTreeMap<u64, Pending>,
    next_id: u64,
    subs: Vec<mpsc::Sender<Value>>,
    pub codex: Option<Arc<codex::Conn>>,
    /// Authenticated device connections.
    pub links: Vec<Link>,
    pub codes: host::Codes,
    /// Addresses the device server listens on.
    pub bound: Vec<SocketAddr>,
    /// The port another program holds, when the device server can't take it.
    pub port_error: Option<u16>,
    /// Asks the device server to look at its addresses again now.
    pub rescan: bool,
    pub tunnel: Arc<Mutex<tunnel::Health>>,
    /// The last "Test connection" result per route url.
    pub route_tests: std::collections::HashMap<String, bool>,
}

/// A paired device's live connection; `tx` reaches it.
pub struct Link {
    pub conn: u64,
    pub device: String,
    pub name: String,
    /// The route it came in on (a route's url).
    pub route: String,
    pub since: u64,
    pub tx: mpsc::Sender<Value>,
}

pub type Shared = Arc<Mutex<State>>;

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

pub fn err(msg: impl Into<String>) -> Value {
    json!({"error": msg.into()})
}

impl State {
    pub fn emit(&mut self, ev: Value) {
        self.subs.retain(|s| s.send(ev.clone()).is_ok());
    }

    fn session_dir(&self, sid: &str) -> PathBuf {
        self.home.join("sessions").join(sid)
    }

    fn plugin_live(&self, sid: &str) -> bool {
        fs::metadata(self.session_dir(sid).join("plugin"))
            .and_then(|m| m.modified())
            .is_ok_and(|t| t.elapsed().is_ok_and(|age| age < PLUGIN_FRESH))
    }

    fn session_json(&self, sid: &str, s: &Session) -> Value {
        let waiting = self
            .pending
            .values()
            .filter(|p| p.session_id == sid)
            .count();
        let status = if waiting > 0 {
            "waiting"
        } else {
            s.status.as_str()
        };
        let (can_send, can_stop) = match s.agent {
            Agent::Claude => {
                let plugin = self.plugin_live(sid);
                (plugin || s.inbox.is_some(), plugin)
            }
            Agent::Codex => (s.subscribed, s.turn.is_some()),
        };
        let title = if s.title.is_empty() {
            Path::new(&s.cwd)
                .file_name()
                .map_or(String::new(), |n| n.to_string_lossy().into())
        } else {
            s.title.clone()
        };
        json!({"session_id": sid, "agent": s.agent.name(), "title": title, "cwd": s.cwd, "status": status,
               "pending": waiting, "can_send": can_send, "can_stop": can_stop, "updated": s.updated})
    }

    pub fn emit_session(&mut self, sid: &str) {
        if let Some(s) = self.sessions.get(sid) {
            let ev = json!({"type": "session", "session": self.session_json(sid, s)});
            self.emit(ev);
        }
    }

    pub fn emit_items(&mut self, sid: &str, items: Vec<Value>) {
        for item in items {
            self.emit(json!({"type": "message", "session_id": sid, "item": item}));
        }
    }

    fn pending_json(id: u64, p: &Pending) -> Value {
        json!({"id": id, "session_id": p.session_id, "kind": claude::kind_of(&p.tool_name),
               "tool_name": p.tool_name, "tool_input": p.tool_input, "created": p.created})
    }

    /// Registers a request and announces it; returns its id.
    pub fn add_pending(&mut self, p: Pending) -> u64 {
        self.next_id += 1;
        let id = self.next_id;
        let (shown, sid) = (State::pending_json(id, &p), p.session_id.clone());
        self.pending.insert(id, p);
        self.emit(json!({"type": "pending", "request": shown}));
        self.emit_session(&sid);
        id
    }

    /// Settles one request: `answer` goes to whoever waits, `by` to the subscribers.
    pub fn settle(&mut self, id: u64, answer: Option<Answer>, by: &str) -> bool {
        let Some(p) = self.pending.remove(&id) else {
            return false;
        };
        let delivered = match p.reply {
            Reply::Hook(tx) => tx.send(answer).is_ok(),
            Reply::Codex {
                rpc_id,
                method,
                params,
            } => match (answer, &self.codex) {
                (Some(a), Some(conn)) => {
                    conn.respond(&rpc_id, codex::result_for(&method, &params, &a))
                }
                (None, _) => true,
                (Some(_), None) => false,
            },
        };
        self.emit(json!({"type": "resolved", "id": id, "session_id": p.session_id, "by": by}));
        let sid = p.session_id;
        self.emit_session(&sid);
        delivered
    }

    pub fn settle_where(&mut self, by: &str, hit: impl Fn(&Pending) -> bool) {
        let ids: Vec<u64> = self
            .pending
            .iter()
            .filter(|(_, p)| hit(p))
            .map(|(id, _)| *id)
            .collect();
        for id in ids {
            self.settle(id, None, by);
        }
    }

    pub fn end_session(&mut self, sid: &str) {
        let Some(s) = self.sessions.remove(sid) else {
            return;
        };
        self.settle_where("ended", |p| p.session_id == sid);
        if s.agent == Agent::Claude {
            let _ = fs::remove_dir_all(self.session_dir(sid));
            self.save();
        }
        self.emit(json!({"type": "session_end", "session_id": sid}));
    }

    pub fn save(&self) {
        let list: Map<String, Value> = self
            .sessions
            .iter()
            .filter(|(_, s)| s.agent == Agent::Claude)
            .map(|(id, s)| {
                let v = json!({"cwd": s.cwd, "title": s.title, "transcript_path": s.transcript_path, "inbox": s.inbox,
                               "status": s.status, "updated": s.updated, "offset": s.offset});
                (id.clone(), v)
            })
            .collect();
        let path = self.home.join("sessions.json");
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, Value::Object(list).to_string()).is_ok() {
            let _ = fs::rename(tmp, path);
        }
    }

    fn load(&mut self) {
        let Ok(text) = fs::read_to_string(self.home.join("sessions.json")) else {
            return;
        };
        let Ok(Value::Object(list)) = serde_json::from_str(&text) else {
            return;
        };
        for (id, v) in list {
            let mut s = Session::new(Agent::Claude);
            s.cwd = v["cwd"].as_str().unwrap_or_default().into();
            s.title = v["title"].as_str().unwrap_or_default().into();
            s.transcript_path = v["transcript_path"].as_str().unwrap_or_default().into();
            s.inbox = v["inbox"].as_str().map(Into::into);
            // A hook that was waiting died with the old daemon.
            s.status = if v["status"] == "working" {
                "working".into()
            } else {
                "idle".into()
            };
            s.updated = v["updated"].as_u64().unwrap_or(0);
            s.offset = v["offset"].as_u64().unwrap_or(0);
            self.sessions.insert(id, s);
        }
    }

    /// Finds a session by full id or unique prefix.
    pub fn find(&self, key: &str) -> Result<(String, Session), String> {
        let hits: Vec<_> = self
            .sessions
            .iter()
            .filter(|(k, _)| k.starts_with(key))
            .collect();
        let hit = hits
            .iter()
            .find(|(k, _)| k.as_str() == key)
            .or(hits.first().filter(|_| hits.len() == 1));
        match hit {
            Some((id, s)) => Ok(((*id).clone(), (*s).clone())),
            None if hits.is_empty() => Err(format!("no session matching {key}")),
            None => Err(format!("{key} matches several sessions")),
        }
    }
}

/// What the daemon connects to besides its control socket.
#[derive(Default)]
pub struct Options {
    /// The Codex app-server control socket; `None` leaves Codex out.
    pub codex_sock: Option<PathBuf>,
    /// Addresses the device server listens on (none: no device server)...
    pub listen: Vec<SocketAddr>,
    /// ...or, when set, localhost and this host's local and private-network addresses,
    /// followed as they change.
    pub auto_listen: bool,
}

impl Options {
    /// The defaults: Codex's managed daemon socket, and the device server on
    /// `host::listen_addrs`. `OARLO_CODEX_SOCKET` and `OARLO_LISTEN` (comma-separated
    /// addresses) override them.
    pub fn from_env() -> Options {
        let home = PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
        // `OARLO_CODEX_SOCKET=off` leaves Codex out; another path points at another app-server.
        let codex_sock = match std::env::var("OARLO_CODEX_SOCKET") {
            Ok(v) if v == "off" => None,
            Ok(v) => Some(PathBuf::from(v)),
            Err(_) => Some(home.join(".codex/app-server-control/app-server-control.sock")),
        };
        match std::env::var("OARLO_LISTEN") {
            Ok(list) => Options {
                codex_sock,
                listen: list
                    .split(',')
                    .filter_map(|a| a.trim().parse().ok())
                    .collect(),
                auto_listen: false,
            },
            Err(_) => Options {
                codex_sock,
                listen: vec![],
                auto_listen: true,
            },
        }
    }
}

/// Listens on `sock` until the process ends. Errors if another daemon is already there.
pub fn serve(sock: &Path, opts: Options) -> io::Result<()> {
    let home = sock.parent().unwrap_or(Path::new(".")).to_path_buf();
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(&home)?;
    if sock.exists() {
        if UnixStream::connect(sock).is_ok() {
            return Err(io::Error::new(
                ErrorKind::AddrInUse,
                "a bridge daemon is already running",
            ));
        }
        fs::remove_file(sock)?; // stale socket of a dead daemon
    }
    let listener = UnixListener::bind(sock)?;
    fs::set_permissions(sock, fs::Permissions::from_mode(0o600))?;
    let mut state = State {
        home: home.clone(),
        sessions: BTreeMap::new(),
        pending: BTreeMap::new(),
        next_id: 0,
        subs: vec![],
        codex: None,
        links: vec![],
        codes: host::Codes::default(),
        bound: vec![],
        port_error: None,
        rescan: false,
        tunnel: Arc::new(Mutex::new(tunnel::Health::default())),
        route_tests: Default::default(),
    };
    state.load();
    activity::prune(&home);
    tunnel::supervise(home.clone(), state.tunnel.clone());
    let state: Shared = Arc::new(Mutex::new(state));

    let watcher = state.clone();
    thread::spawn(move || watch(&watcher));
    if let Some(csock) = opts.codex_sock {
        let st = state.clone();
        thread::spawn(move || codex::run(&st, &csock));
    }
    if opts.auto_listen || !opts.listen.is_empty() {
        server::serve(state.clone(), opts.listen, opts.auto_listen);
    }
    for conn in listener.incoming() {
        let (conn, state) = (conn?, state.clone());
        thread::spawn(move || {
            let _ = handle(conn, &state);
        });
    }
    Ok(())
}

fn handle(conn: UnixStream, st: &Shared) -> io::Result<()> {
    let mut line = String::new();
    BufReader::new(&conn).read_line(&mut line)?;
    let req: Value =
        serde_json::from_str(&line).map_err(|e| io::Error::new(ErrorKind::InvalidData, e))?;
    let reply = match req["op"].as_str() {
        Some("hook") => on_hook(st, &req, &conn),
        Some("subscribe") => {
            let rx = subscribe(st);
            let mut conn = conn;
            for ev in rx {
                writeln!(conn, "{ev}")?;
            }
            return Ok(());
        }
        Some(op) if LOCAL_OPS.contains(&op) => local(st, &req),
        _ => dispatch(st, &req),
    };
    writeln!(&conn, "{reply}")
}

/// Ops only this host's own user can make, through the control socket (mode 600):
/// devices never reach them.
const LOCAL_OPS: [&str; 21] = [
    "status",
    "pair_code",
    "devices",
    "revoke",
    "reset_credentials",
    "routes",
    "route_add",
    "route_remove",
    "route_edit",
    "route_set",
    "route_order",
    "route_test",
    "service_set",
    "port_set",
    "activity",
    "tunnel_add",
    "tunnel_remove",
    "tunnel_zones",
    "tunnel_setup",
    "tunnel_check",
    "agents",
];

/// Disconnects every live connection of the devices `which` accepts.
fn drop_links(st: &Shared, code: &str, which: impl Fn(&str) -> bool) {
    let mut g = st.lock().unwrap();
    for l in g.links.iter().filter(|l| which(&l.device)) {
        let _ =
            l.tx.send(json!({"type": "error", "code": code, "close": true}));
    }
    g.links.retain(|l| !which(&l.device));
}

/// Routes as the desktop shows them: each with its state (`in_use`, `available`,
/// `unreachable`, `off`) and, when it can't be reached, why.
fn route_states(st: &Shared) -> Vec<Value> {
    let (home, bound, used, tests, health) = {
        let g = st.lock().unwrap();
        let used: Vec<String> = g.links.iter().map(|l| l.route.clone()).collect();
        (
            g.home.clone(),
            g.bound.clone(),
            used,
            g.route_tests.clone(),
            g.tunnel.lock().unwrap().clone(),
        )
    };
    host::route_list(&home, &bound)
        .into_iter()
        .map(|mut r| {
            let url = r["url"].as_str().unwrap_or_default().to_string();
            let down = match r["type"].as_str() {
                Some("tunnel") => health.ok == Some(false) || health.error.is_some(),
                _ => tests.get(&url) == Some(&false),
            };
            r["state"] = if r["off"] == true {
                "off"
            } else if used.contains(&url) {
                "in_use"
            } else if down {
                "unreachable"
            } else {
                "available"
            }
            .into();
            if down && r["type"] == "tunnel" {
                r["reason"] = health
                    .error
                    .clone()
                    .unwrap_or_else(|| "tunnel_down".into())
                    .into();
            } else if down {
                r["reason"] = "no_answer".into();
            }
            r
        })
        .collect()
}

/// What is wrong, most serious first: `port_in_use`, `tunnel_down`, `cloudflared_missing`, `route_down`.
fn problems(st: &Shared) -> Vec<Value> {
    let port_error = st.lock().unwrap().port_error;
    let mut out = vec![];
    if let Some(p) = port_error {
        out.push(json!({"code": "port_in_use", "port": p}));
    }
    for r in route_states(st) {
        if r["state"] == "unreachable" {
            let code = r["reason"]
                .as_str()
                .filter(|c| *c == "cloudflared_missing" || *c == "tunnel_down");
            out.push(
                json!({"code": code.unwrap_or("route_down"), "url": r["url"], "label": r["label"]}),
            );
        }
    }
    out
}

fn local(st: &Shared, req: &Value) -> Value {
    let home = st.lock().unwrap().home.clone();
    let host_changed = |st: &Shared| {
        st.lock().unwrap().rescan = true;
        let host = server::info(st);
        st.lock()
            .unwrap()
            .emit(json!({"type": "host", "host": host}));
    };
    let ok = |r: Result<(), String>| r.map_or_else(err, |()| json!({"ok": true}));
    match req["op"].as_str() {
        Some("status") => {
            let problems = problems(st);
            let g = st.lock().unwrap();
            let mut online: Vec<&str> = g.links.iter().map(|l| l.device.as_str()).collect();
            online.sort();
            online.dedup();
            json!({"version": env!("CARGO_PKG_VERSION"), "devices": online.len(), "codex": g.codex.is_some(),
                   "sessions": g.sessions.len(), "waiting": g.pending.len(), "listening": !g.bound.is_empty(),
                   "service": host::service_on(&home), "port": host::port(&home), "problems": problems,
                   "host": {"id": host::id(&home), "name": host::name(&home), "kind": host::kind()},
                   "paired": host::devices(&home).len()})
        }
        // A pairing code and the link (and QR code) that carries it; routes that can't be
        // reached now are left out of the link and listed as `left_out`.
        Some("pair_code") => {
            let Some((code, expires_in)) = st.lock().unwrap().codes.current() else {
                return err("too many wrong pairing codes; try again in a minute");
            };
            let info = server::info(st);
            let states = route_states(st);
            let down = |url: &Value| {
                states
                    .iter()
                    .any(|r| r["url"] == *url && r["state"] == "unreachable")
            };
            let mut link = format!(
                "oarlo://pair?h={}&n={}&k={}&c={code}",
                setup::encode(info["id"].as_str().unwrap_or("")),
                setup::encode(info["name"].as_str().unwrap_or("")),
                info["kind"].as_str().unwrap_or("")
            );
            let (mut included, mut left_out) = (vec![], vec![]);
            for r in info["routes"].as_array().into_iter().flatten() {
                if down(&r["url"]) {
                    left_out.push(r.clone());
                } else {
                    link += &format!("&r={}", setup::encode(r["url"].as_str().unwrap_or("")));
                    included.push(r.clone());
                }
            }
            json!({"code": code, "expires_in": expires_in, "link": link, "host": info,
                   "included": included, "left_out": left_out})
        }
        Some("devices") => {
            let live: Vec<(String, String, u64)> = st
                .lock()
                .unwrap()
                .links
                .iter()
                .map(|l| (l.device.clone(), l.route.clone(), l.since))
                .collect();
            let list: Vec<Value> = host::devices(&home)
                .into_iter()
                .map(|d| {
                    let on = live.iter().find(|(id, ..)| d["id"] == id.as_str());
                    json!({"id": d["id"], "name": d["name"], "paired_at": d["paired_at"],
                           "last_seen": d["last_seen"], "online": on.is_some(),
                           "route": on.map(|(_, r, _)| server::route_label(st, r)), "since": on.map(|(.., s)| *s)})
                })
                .collect();
            json!({"devices": list})
        }
        Some("revoke") => match host::revoke_device(&home, req["device"].as_str().unwrap_or("")) {
            Ok(id) => {
                drop_links(st, "revoked", |d| d == id);
                json!({"ok": true, "device": id})
            }
            Err(e) => err(e),
        },
        // Every device must pair again.
        Some("reset_credentials") => {
            for d in host::devices(&home) {
                let _ = host::revoke_device(&home, d["id"].as_str().unwrap_or_default());
            }
            drop_links(st, "revoked", |_| true);
            json!({"ok": true})
        }
        Some("routes") => {
            json!({"routes": route_states(st), "tailscale": host::on_path("tailscale") || std::path::Path::new("/Applications/Tailscale.app").exists()})
        }
        Some("route_add") => match host::add_route(
            &home,
            req["url"].as_str().unwrap_or(""),
            req["kind"]
                .as_str()
                .or((req["public"] == true).then_some("public")),
            req["network"].as_str(),
        ) {
            Ok(r) => {
                host_changed(st);
                json!({"ok": true, "route": r})
            }
            Err(e) => err(e),
        },
        Some("route_edit") => match host::edit_route(
            &home,
            req["url"].as_str().unwrap_or(""),
            req["new_url"].as_str().unwrap_or(""),
            req["kind"].as_str(),
            req["network"].as_str(),
        ) {
            Ok(r) => {
                host_changed(st);
                json!({"ok": true, "route": r})
            }
            Err(e) => err(e),
        },
        Some("route_remove") => {
            let r = host::remove_route(&home, req["url"].as_str().unwrap_or(""));
            host_changed(st);
            ok(r)
        }
        Some("route_set") => {
            let r =
                host::set_route_off(&home, req["url"].as_str().unwrap_or(""), req["off"] == true)
                    .map_err(|e| e.to_string());
            host_changed(st);
            ok(r)
        }
        Some("route_order") => {
            let r =
                host::set_setting(&home, "order", req["urls"].clone()).map_err(|e| e.to_string());
            host_changed(st);
            ok(r)
        }
        // Does this address answer? Also remembered for the route's state.
        Some("route_test") => {
            let url = req["url"].as_str().unwrap_or("").to_string();
            let up = tunnel::probe(&url);
            st.lock().unwrap().route_tests.insert(url, up);
            json!({"ok": up})
        }
        Some("service_set") => {
            let on = req["on"] != false;
            if let Err(e) = host::set_setting(&home, "service", on.into()) {
                return err(e.to_string());
            }
            if !on {
                drop_links(st, "service_off", |_| true);
            }
            json!({"ok": true, "service": on})
        }
        Some("port_set") => {
            let Some(port) = req["port"]
                .as_u64()
                .and_then(|p| u16::try_from(p).ok())
                .filter(|p| *p >= 1024)
            else {
                return err("the port must be a number from 1024 to 65535");
            };
            let r = host::set_setting(&home, "port", port.into()).map_err(|e| e.to_string());
            host_changed(st);
            ok(r)
        }
        Some("activity") => {
            json!({"activity": activity::list(&home, req["device"].as_str(), req["action"].as_str())})
        }
        Some("tunnel_add") => match tunnel::add(
            &home,
            req["url"].as_str().unwrap_or(""),
            req["token"].as_str(),
        ) {
            Ok(_) => {
                tunnel::recheck(&st.lock().unwrap().tunnel);
                host_changed(st);
                json!({"ok": true})
            }
            Err(e) => err(e),
        },
        Some("tunnel_remove") => {
            let r = tunnel::remove(&home);
            host_changed(st);
            ok(r)
        }
        Some("tunnel_zones") => tunnel::zones(req["api_token"].as_str().unwrap_or("")).map_or_else(
            err,
            |z| json!({"zones": z, "token_link": tunnel::TOKEN_LINK}),
        ),
        Some("tunnel_setup") => {
            let step = req["step"].as_str().unwrap_or("");
            match tunnel::setup_step(&home, step, req) {
                Ok(v) => {
                    if step == "start" {
                        tunnel::recheck(&st.lock().unwrap().tunnel);
                        host_changed(st);
                    }
                    json!({"ok": true, "result": v})
                }
                Err(e) => err(e),
            }
        }
        // "Check again": probe the tunnel (and wait a little for a fresh cloudflared).
        Some("tunnel_check") => {
            let url = tunnel::route(&home).and_then(|r| r["url"].as_str().map(str::to_string));
            let up =
                url.is_some_and(|u| tunnel::wait_connected(&u, req["wait"].as_u64().unwrap_or(0)));
            st.lock().unwrap().tunnel.lock().unwrap().ok = Some(up);
            json!({"ok": up})
        }
        Some("agents") => {
            let g = st.lock().unwrap();
            let running = g
                .sessions
                .values()
                .filter(|s| s.status == "working")
                .count();
            json!({"sessions": g.sessions.len(), "running": running, "waiting": g.pending.len(),
                   "codex_connected": g.codex.is_some()})
        }
        _ => err("unknown op"),
    }
}

/// Registers a subscriber. It first gets the current sessions and open requests, so it
/// needs no separate snapshot.
pub fn subscribe(st: &Shared) -> mpsc::Receiver<Value> {
    let (tx, rx) = mpsc::channel();
    let mut g = st.lock().unwrap();
    for (id, s) in &g.sessions {
        let _ = tx.send(json!({"type": "session", "session": g.session_json(id, s)}));
    }
    for (id, p) in &g.pending {
        let _ = tx.send(json!({"type": "pending", "request": State::pending_json(*id, p)}));
    }
    g.subs.push(tx);
    rx
}

/// The requests the phone (and the CLI) can make.
pub fn dispatch(st: &Shared, req: &Value) -> Value {
    match req["op"].as_str() {
        Some("sessions") => {
            let g = st.lock().unwrap();
            json!({"sessions": g.sessions.iter().map(|(id, s)| g.session_json(id, s)).collect::<Vec<_>>()})
        }
        Some("pending") => {
            let g = st.lock().unwrap();
            json!({"pending": g.pending.iter().map(|(id, p)| State::pending_json(*id, p)).collect::<Vec<_>>()})
        }
        Some("answer") => on_answer(st, req),
        Some("send") => on_send(st, req),
        Some("stop") => on_stop(st, req),
        Some("history") => on_history(st, req),
        _ => err("unknown op"),
    }
}

fn on_hook(st: &Shared, req: &Value, conn: &UnixStream) -> Value {
    let ev = &req["event"];
    let (Some(sid), Some(name)) = (ev["session_id"].as_str(), ev["hook_event_name"].as_str())
    else {
        return json!({});
    };
    let mut g = st.lock().unwrap();
    if name == "SessionEnd" {
        g.end_session(sid);
        return json!({});
    }
    let is_new = !g.sessions.contains_key(sid);
    let s = g
        .sessions
        .entry(sid.to_string())
        .or_insert_with(|| Session::new(Agent::Claude));
    for (dst, key) in [
        (&mut s.cwd, "cwd"),
        (&mut s.transcript_path, "transcript_path"),
    ] {
        if let Some(v) = ev[key].as_str() {
            *dst = v.into();
        }
    }
    if let Some(i) = req["inbox"].as_str() {
        s.inbox = Some(i.into());
    }
    if is_new {
        // Stream only what is written from now on; `history` covers the past.
        let text = fs::read_to_string(&s.transcript_path).unwrap_or_default();
        s.offset = text.len() as u64;
        s.title = text
            .lines()
            .filter_map(claude::title_of)
            .next_back()
            .unwrap_or_default();
    }
    if s.title.is_empty() && name == "UserPromptSubmit" {
        s.title = ev["prompt"]
            .as_str()
            .unwrap_or_default()
            .chars()
            .take(60)
            .collect();
    }
    s.updated = now();
    let before = s.status.clone();
    match name {
        "UserPromptSubmit" => s.status = "working".into(),
        "Stop" | "StopFailure" | "Interrupt" => s.status = "idle".into(),
        _ => {}
    }
    let changed = is_new || s.status != before;

    let agent = ev["agent_id"].as_str().map(str::to_string);
    let tool = ev["tool_name"].as_str().unwrap_or("").to_string();
    match name {
        // The turn is over: nothing asked in it can still be open.
        "Stop" | "StopFailure" | "Interrupt" => {
            g.settle_where("cancelled", |p| p.session_id == sid)
        }
        // The tool ran, so the desktop answered first. Match the input too, as parallel
        // calls of one tool are common; the answers the desktop filled in are ignored.
        "PostToolUse" => {
            let hit = g
                .pending
                .iter()
                .find(|(_, p)| {
                    p.session_id == sid
                        && p.tool_name == tool
                        && same_call(&p.tool_input, &ev["tool_input"])
                })
                .map(|(id, _)| *id);
            if let Some(id) = hit {
                g.settle(id, None, "desktop");
            }
        }
        // Every call of the batch has resolved, so anything still held for this loop was
        // answered on the desktop (a denial there fires no hook of its own).
        "PostToolBatch" => {
            g.settle_where("desktop", |p| p.session_id == sid && p.agent_id == agent)
        }
        "PermissionRequest" => {
            let (tx, rx) = mpsc::channel();
            let tool_input = ev["tool_input"].clone();
            let p = Pending {
                session_id: sid.into(),
                agent_id: agent,
                tool_name: tool.clone(),
                tool_input: tool_input.clone(),
                created: now(),
                reply: Reply::Hook(tx),
            };
            let id = g.add_pending(p);
            g.save();
            drop(g);
            return wait_answer(st, id, &rx, conn, &tool, &tool_input);
        }
        _ => {}
    }
    if changed {
        g.save();
        g.emit_session(sid);
    }
    json!({})
}

/// Blocks the hook until an answer comes, or until Claude gives up on the hook (its
/// timeout kills the process, which closes the connection).
fn wait_answer(
    st: &Shared,
    id: u64,
    rx: &mpsc::Receiver<Option<Answer>>,
    conn: &UnixStream,
    tool: &str,
    input: &Value,
) -> Value {
    loop {
        match rx.recv_timeout(TICK) {
            Ok(Some(a)) => return json!({"output": claude::permission_output(tool, input, &a)}),
            Ok(None) | Err(RecvTimeoutError::Disconnected) => return json!({}),
            Err(RecvTimeoutError::Timeout) if hook_gone(conn) => {
                st.lock().unwrap().settle(id, None, "timeout");
                return json!({});
            }
            Err(RecvTimeoutError::Timeout) => {}
        }
    }
}

/// The hook sends one line and then only waits, so a readable end of stream means it died.
fn hook_gone(conn: &UnixStream) -> bool {
    if conn.set_nonblocking(true).is_err() {
        return false;
    }
    let gone = match (&mut &*conn).read(&mut [0u8; 1]) {
        Ok(0) => true,
        Err(e) => e.kind() != ErrorKind::WouldBlock,
        Ok(_) => false,
    };
    let _ = conn.set_nonblocking(false);
    gone
}

fn same_call(a: &Value, b: &Value) -> bool {
    fn strip(v: &Value) -> Value {
        let mut v = v.clone();
        if let Some(o) = v.as_object_mut() {
            o.remove("answers");
        }
        v
    }
    strip(a) == strip(b)
}

/// Background loop: turns new Claude transcript lines into `message` events and drops
/// Claude sessions whose process is gone without a SessionEnd (a crash, a kill).
fn watch(st: &Shared) {
    let mut tick = 0u64;
    loop {
        thread::sleep(TICK);
        tick += 1;
        let files: Vec<(String, String, u64)> = {
            let g = st.lock().unwrap();
            g.sessions
                .iter()
                .filter(|(_, s)| s.agent == Agent::Claude)
                .map(|(id, s)| (id.clone(), s.transcript_path.clone(), s.offset))
                .collect()
        };
        for (sid, path, offset) in files {
            let Some((consumed, lines)) = read_new_lines(Path::new(&path), offset) else {
                continue;
            };
            let mut g = st.lock().unwrap();
            let Some(s) = g.sessions.get_mut(&sid) else {
                continue;
            };
            s.offset = offset + consumed;
            let title = lines.iter().filter_map(|l| claude::title_of(l)).next_back();
            if let Some(t) = title.filter(|t| *t != s.title) {
                s.title = t;
                g.emit_session(&sid);
            }
            let items = lines.iter().flat_map(|l| claude::items(l)).collect();
            g.emit_items(&sid, items);
            g.save();
        }
        if tick.is_multiple_of(LIVENESS_EVERY) {
            let inboxes: Vec<(String, String)> = {
                let g = st.lock().unwrap();
                g.sessions
                    .iter()
                    .filter_map(|(id, s)| Some((id.clone(), s.inbox.clone()?)))
                    .collect()
            };
            for (sid, inbox) in inboxes {
                let mut g = st.lock().unwrap();
                if UnixStream::connect(&inbox).is_err() && !g.plugin_live(&sid) {
                    g.end_session(&sid);
                }
            }
        }
    }
}

/// Complete lines written after `offset`; a half-written last line waits for the next tick.
fn read_new_lines(path: &Path, offset: u64) -> Option<(u64, Vec<String>)> {
    let mut f = fs::File::open(path).ok()?;
    let len = f.metadata().ok()?.len();
    if len <= offset {
        return None;
    }
    f.seek(SeekFrom::Start(offset)).ok()?;
    let mut buf = Vec::new();
    f.take(len - offset).read_to_end(&mut buf).ok()?;
    let end = buf.iter().rposition(|b| *b == b'\n')? + 1;
    let lines = String::from_utf8_lossy(&buf[..end])
        .lines()
        .map(str::to_string)
        .collect();
    Some((end as u64, lines))
}

fn on_answer(st: &Shared, req: &Value) -> Value {
    let Some(id) = req["id"].as_u64() else {
        return err("id is required");
    };
    let answer = match Answer::from_json(&req["answer"]) {
        Ok(a) => a,
        Err(e) => return err(e),
    };
    let mut g = st.lock().unwrap();
    let Some(p) = g.pending.get(&id) else {
        return err("no such request (already answered?)");
    };
    match (&answer, claude::kind_of(&p.tool_name)) {
        (Answer::Allow, "question") => {
            return err(r#"a question needs {"answers": ...} or a deny"#);
        }
        (Answer::Answers(_), k) if k != "question" => {
            return err("answers only apply to questions");
        }
        _ => {}
    }
    if g.settle(id, Some(answer), "phone") {
        json!({"ok": true})
    } else {
        err("the agent is no longer waiting for this")
    }
}

static SEQ: AtomicU64 = AtomicU64::new(0);

/// Hands a message to the plugin in that session; the rename makes it appear whole.
fn drop_in_inbox(g: &State, sid: &str, msg: &Value) -> io::Result<PathBuf> {
    let dir = g.session_dir(sid).join("inbox");
    fs::create_dir_all(&dir)?;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let name = format!("{nanos:024}-{:06}", SEQ.fetch_add(1, Ordering::Relaxed));
    let tmp = dir.join(format!("{name}.tmp"));
    fs::write(&tmp, msg.to_string())?;
    let path = dir.join(format!("{name}.json"));
    fs::rename(tmp, &path)?;
    Ok(path)
}

fn codex_conn(st: &Shared) -> Result<Arc<codex::Conn>, Value> {
    st.lock()
        .unwrap()
        .codex
        .clone()
        .ok_or_else(|| err("Codex is not connected"))
}

/// Claude: with the plugin the message shows as the user's own bubble (`wait` false lets
/// it enter a running turn, as typing does); without it, it goes to the session's inbox
/// socket and shows as "Message from another session". Codex: a new turn, or steering
/// the running one.
fn on_send(st: &Shared, req: &Value) -> Value {
    let (Some(key), Some(text)) = (req["session"].as_str(), req["text"].as_str()) else {
        return err("session and text are required");
    };
    if text.trim().is_empty() {
        return err("text is empty");
    }
    let g = st.lock().unwrap();
    let (sid, s) = match g.find(key) {
        Ok(x) => x,
        Err(e) => return err(e),
    };
    if s.agent == Agent::Codex {
        drop(g);
        let conn = match codex_conn(st) {
            Ok(c) => c,
            Err(e) => return e,
        };
        return match conn.send(&sid, s.turn.as_deref(), text) {
            Ok(()) => json!({"ok": true, "via": "codex"}),
            Err(e) => err(e),
        };
    }
    if g.plugin_live(&sid) {
        let msg = json!({"text": text, "wait": req["wait"] == true});
        return match drop_in_inbox(&g, &sid, &msg) {
            Ok(_) => json!({"ok": true, "via": "plugin"}),
            Err(e) => err(format!("cannot write the session inbox: {e}")),
        };
    }
    drop(g);
    match s.inbox {
        Some(inbox) => match claude::send_to_inbox(&inbox, text) {
            Ok(()) => json!({"ok": true, "via": "socket"}),
            Err(e) => err(format!(
                "could not reach the session ({e}); it may have exited"
            )),
        },
        None => err("the Oarlo plugin is not running in this session and it has no inbox socket"),
    }
}

fn on_stop(st: &Shared, req: &Value) -> Value {
    let Some(key) = req["session"].as_str() else {
        return err("session is required");
    };
    let g = st.lock().unwrap();
    let (sid, s) = match g.find(key) {
        Ok(x) => x,
        Err(e) => return err(e),
    };
    if s.agent == Agent::Codex {
        drop(g);
        let Some(turn) = s.turn else {
            return err("nothing is running");
        };
        return match codex_conn(st).and_then(|c| {
            c.call("turn/interrupt", json!({"threadId": sid, "turnId": turn}))
                .map_err(err)
        }) {
            Ok(_) => json!({"ok": true}),
            Err(e) => e,
        };
    }
    if !g.plugin_live(&sid) {
        return err("stopping needs the Oarlo plugin running in this session");
    }
    let result = g.session_dir(&sid).join("stop-result");
    let _ = fs::remove_file(&result);
    if let Err(e) = drop_in_inbox(&g, &sid, &json!({"stop": true})) {
        return err(format!("cannot write the session inbox: {e}"));
    }
    drop(g);
    // The plugin polls twice a second and writes what happened.
    for _ in 0..30 {
        thread::sleep(Duration::from_millis(100));
        if let Ok(outcome) = fs::read_to_string(&result) {
            return match outcome.as_str() {
                "stopped" => json!({"ok": true}),
                "no running turn" => err("nothing is running"),
                other => err(other),
            };
        }
    }
    json!({"ok": true, "note": "stop requested; the session has not confirmed it yet"})
}

fn on_history(st: &Shared, req: &Value) -> Value {
    let Some(key) = req["session"].as_str() else {
        return err("session is required");
    };
    let limit = req["limit"].as_u64().unwrap_or(50) as usize;
    let found = st.lock().unwrap().find(key);
    let (sid, s) = match found {
        Ok(x) => x,
        Err(e) => return err(e),
    };
    let items = match s.agent {
        Agent::Claude => claude::history(Path::new(&s.transcript_path), limit)
            .map_err(|e| format!("cannot read the transcript: {e}")),
        Agent::Codex => codex_conn(st)
            .map_err(|e| e["error"].as_str().unwrap_or_default().to_string())
            .and_then(|c| c.history(&sid, limit)),
    };
    match items {
        Ok(items) => json!({"session_id": sid, "items": items}),
        Err(e) => err(e),
    }
}
