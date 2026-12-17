//! This host as devices see it: its identity, the routes that reach it, the devices
//! paired with it, and the pairing codes that let a new device in.
//! Terms follow docs/design/glossary.md (host, device, route, pair, revoke).
//!
//! Files under the bridge home:
//! - `host.json`: `{"id": "...", "name": "..."}`; the id is made once, the name optional
//! - `devices.json`: the paired devices and their credentials (mode 600)
//! - `routes.json`: routes added by hand, `[{"type": "tunnel", "url": "wss://..."}]`
//! - `settings.json`: `{"port": 7600, "service": true, "order": [url…], "off": [url…]}`
use hmac::{Hmac, Mac};
use serde_json::{Value, json};
use sha2::Sha256;
use std::{
    fs,
    io::{self, Read, Write},
    net::{IpAddr, Ipv4Addr, SocketAddr},
    os::unix::fs::OpenOptionsExt,
    path::Path,
    process::Command,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

pub const PORT: u16 = 7600;
/// How long a pairing code is valid.
pub const CODE_TTL: Duration = Duration::from_secs(600);
/// Wrong codes allowed before every open code is dropped.
const CODE_ATTEMPTS: u32 = 5;

pub fn random_hex(bytes: usize) -> String {
    let mut b = vec![0u8; bytes];
    if fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut b))
        .is_err()
    {
        // Never expected on macOS or Linux; fall back to the clock rather than fail.
        let n = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        b = n
            .to_le_bytes()
            .iter()
            .cycle()
            .take(bytes)
            .copied()
            .collect();
    }
    hex::encode(b)
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn write_private(path: &Path, text: &str) -> io::Result<()> {
    let tmp = path.with_extension("tmp");
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(&tmp)?;
    f.write_all(text.as_bytes())?;
    fs::rename(tmp, path)
}

fn read_json(path: &Path) -> Value {
    fs::read_to_string(path)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or(Value::Null)
}

fn run(cmd: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(cmd).args(args).output().ok()?;
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (out.status.success() && !s.is_empty()).then_some(s)
}

/// The host's id, made on first use.
pub fn id(home: &Path) -> String {
    let path = home.join("host.json");
    let mut v = read_json(&path);
    if let Some(id) = v["id"].as_str() {
        return id.to_string();
    }
    let id = random_hex(16);
    if !v.is_object() {
        v = json!({});
    }
    v["id"] = id.clone().into();
    let _ = write_private(&path, &v.to_string());
    id
}

/// The name devices show: `host.json`'s `name`, else the computer's name.
pub fn name(home: &Path) -> String {
    if let Some(n) = read_json(&home.join("host.json"))["name"].as_str() {
        return n.to_string();
    }
    if cfg!(target_os = "macos")
        && let Some(n) = run("scutil", &["--get", "ComputerName"])
    {
        return n;
    }
    run("hostname", &[]).unwrap_or_else(|| "Host".into())
}

/// `mac`, `linux` (a desktop), `server` (no display) or `windows`.
pub fn kind() -> &'static str {
    if cfg!(target_os = "macos") {
        "mac"
    } else if cfg!(windows) {
        "windows"
    } else if std::env::var_os("DISPLAY").is_some() || std::env::var_os("WAYLAND_DISPLAY").is_some()
    {
        "linux"
    } else {
        "server"
    }
}

/// The operating system and its version, e.g. "macOS 27.3".
pub fn system() -> String {
    if cfg!(target_os = "macos") {
        return run("sw_vers", &["-productVersion"])
            .map_or("macOS".into(), |v| format!("macOS {v}"));
    }
    let release = fs::read_to_string("/etc/os-release").unwrap_or_default();
    release
        .lines()
        .find_map(|l| l.strip_prefix("PRETTY_NAME="))
        .map(|v| v.trim_matches('"').to_string())
        .unwrap_or_else(|| std::env::consts::OS.into())
}

/// Whether `cmd` is on PATH.
pub fn on_path(cmd: &str) -> bool {
    std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).any(|d| d.join(cmd).is_file()))
        .unwrap_or(false)
}

/// The kind of route an address is, and its label when the network is known.
pub fn classify(ip: IpAddr, interface: &str) -> (&'static str, Option<&'static str>) {
    let IpAddr::V4(v4) = ip else {
        return ("lan", None);
    };
    let o = v4.octets();
    if o[0] == 100 && (64..128).contains(&o[1]) {
        return ("private", Some("Tailscale"));
    }
    if interface.starts_with("zt") {
        return ("private", Some("ZeroTier"));
    }
    if interface.starts_with("wg") {
        return ("private", Some("WireGuard"));
    }
    if v4.is_loopback() {
        return ("lan", Some("This computer"));
    }
    ("lan", None)
}

/// This machine's local-network and private-network IPv4 addresses, with their kinds.
pub fn interfaces() -> Vec<(Ipv4Addr, &'static str, Option<&'static str>)> {
    let mut out: Vec<_> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|i| match i.ip() {
            IpAddr::V4(v4)
                if !v4.is_loopback()
                    && (v4.is_private() || classify(IpAddr::V4(v4), &i.name).0 == "private") =>
            {
                let (kind, label) = classify(IpAddr::V4(v4), &i.name);
                Some((v4, kind, label))
            }
            _ => None,
        })
        .collect();
    out.sort();
    out.dedup();
    out
}

// ---- settings ----

pub fn settings(home: &Path) -> Value {
    match read_json(&home.join("settings.json")) {
        Value::Object(m) => Value::Object(m),
        _ => json!({}),
    }
}

pub fn set_setting(home: &Path, key: &str, value: Value) -> io::Result<()> {
    let mut v = settings(home);
    v[key] = value;
    write_private(&home.join("settings.json"), &v.to_string())
}

/// The device server's port (`settings.json` `port`, default 7600).
pub fn port(home: &Path) -> u16 {
    settings(home)["port"]
        .as_u64()
        .and_then(|p| u16::try_from(p).ok())
        .filter(|p| *p >= 1024)
        .unwrap_or(PORT)
}

/// Whether devices may connect (the service switch; on unless turned off).
pub fn service_on(home: &Path) -> bool {
    settings(home)["service"] != false
}

/// Where the device server listens: localhost and the addresses of `interfaces`, never 0.0.0.0.
pub fn listen_addrs(port: u16) -> Vec<SocketAddr> {
    let mut out = vec![SocketAddr::from(([127, 0, 0, 1], port))];
    out.extend(
        interfaces()
            .into_iter()
            .map(|(ip, ..)| SocketAddr::new(IpAddr::V4(ip), port)),
    );
    out
}

/// Which app put this Mac on its private network, when it can be told: "Surge", "Tailscale".
pub fn private_source() -> Option<&'static str> {
    let running = |args: &[&str]| {
        Command::new("pgrep")
            .args(args)
            .output()
            .is_ok_and(|o| o.status.success())
    };
    if running(&["-x", "Surge"]) {
        Some("Surge")
    } else if running(&["-if", "Tailscale.app|IPNExtension|tailscaled"]) {
        Some("Tailscale")
    } else {
        None
    }
}

/// Every route of this host in trying order, turned-off ones included (`"off": true`):
/// the `bound` addresses (localhost only when it is the only one),
/// the tunnel, and the routes added by hand.
pub fn route_list(home: &Path, bound: &[SocketAddr]) -> Vec<Value> {
    let only_local = bound.iter().all(|a| a.ip().is_loopback());
    let names: Vec<(IpAddr, String)> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .map(|i| (i.ip(), i.name))
        .collect();
    let mut source: Option<Option<&str>> = None;
    let mut out: Vec<Value> = bound
        .iter()
        .filter(|a| only_local || !a.ip().is_loopback())
        .map(|a| {
            let iface = names
                .iter()
                .find(|(ip, _)| *ip == a.ip())
                .map_or("", |(_, n)| n.as_str());
            let (kind, label) = classify(a.ip(), iface);
            let mut r = json!({"type": kind, "url": format!("ws://{a}"), "label": label});
            if label == Some("Tailscale") {
                r["source"] = (*source.get_or_insert_with(private_source)).into();
            }
            r
        })
        .collect();
    if let Some(t) = crate::tunnel::route(home) {
        out.push(t);
    }
    if let Value::Array(manual) = read_json(&home.join("routes.json")) {
        out.extend(
            manual
                .into_iter()
                .filter(|r| r["url"].is_string())
                .map(|mut r| {
                    r["manual"] = true.into();
                    r
                }),
        );
    }
    let set = settings(home);
    let urls = |k: &str| -> Vec<String> {
        set[k]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_string)
            .collect()
    };
    let (order, off) = (urls("order"), urls("off"));
    // Routes named in `order` first, in that order, whatever their kind: devices try them top
    // down. New ones after, nearest kind first (the local network, private networks, public
    // addresses), as found.
    out.sort_by_key(|r| {
        let rank = match r["type"].as_str() {
            Some("lan") => 0,
            Some("private") => 1,
            _ => 2,
        };
        (
            order
                .iter()
                .position(|u| r["url"] == u.as_str())
                .unwrap_or(usize::MAX),
            rank,
        )
    });
    for r in &mut out {
        r["off"] = off.iter().any(|u| r["url"] == u.as_str()).into();
    }
    out
}

/// The routes devices are told about: `route_list` without the turned-off ones.
pub fn routes(home: &Path, bound: &[SocketAddr]) -> Vec<Value> {
    route_list(home, bound)
        .into_iter()
        .filter(|r| r["off"] != true)
        .map(|mut r| {
            if let Value::Object(m) = &mut r {
                m.remove("off");
                m.remove("manual");
            }
            r
        })
        .collect()
}

/// Turns a route on or off for devices.
pub fn set_route_off(home: &Path, url: &str, off: bool) -> io::Result<()> {
    let mut list: Vec<Value> = settings(home)["off"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    list.retain(|u| u != url);
    if off {
        list.push(url.into());
    }
    set_setting(home, "off", Value::Array(list))
}

fn private_ip(host: &str) -> bool {
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(v4)) => {
            v4.is_private() || (v4.octets()[0] == 100 && (64..128).contains(&v4.octets()[1]))
        }
        _ => host.ends_with(".ts.net") || host.ends_with(".local"),
    }
}

/// Checks a route someone adds by hand: a private-network address may be `ws://`; tunnels
/// and public addresses must be `wss://`.
/// A Surge Ponte name: `<ponte name>.sgponte`, which Surge resolves on the user's devices.
fn is_ponte(host: &str) -> bool {
    host.strip_suffix(".sgponte").is_some_and(|n| {
        !n.is_empty()
            && n.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    })
}

pub fn check_manual_route(url: &str) -> Result<&'static str, String> {
    let (secure, rest) = match url.split_once("://") {
        Some(("wss", r)) => (true, r),
        Some(("ws", r)) => (false, r),
        _ => return Err("a route is a ws:// or wss:// address".into()),
    };
    let host = rest.split(['/', ':']).next().unwrap_or("");
    if host.is_empty() {
        return Err("the route has no host name".into());
    }
    // Surge Ponte's names reach this Mac from the user's other Surge devices, end to end encrypted.
    if private_ip(host) || is_ponte(host) {
        return Ok("private");
    }
    if !secure {
        return Err("tunnel and public routes must use wss:// (an encrypted connection)".into());
    }
    Ok(if host.parse::<IpAddr>().is_ok() {
        "public"
    } else {
        "tunnel"
    })
}

/// The networks a private route can be on, as the desktop's "Add private network" lists them.
pub const PRIVATE_NETWORKS: &[&str] = &["Tailscale", "ZeroTier", "WireGuard", "Surge Ponte"];

/// Adds a route by hand. `kind` is the user's choice, "private" or "public" (else guessed from the
/// address); a private route may be any ws:// or wss:// address (the network encrypts it), and
/// `network` names its network (one of `PRIVATE_NETWORKS`; guessed from the address when absent).
/// The route a manual entry makes, checked: its kind and its network's name.
fn manual_route(url: &str, kind: Option<&str>, network: Option<&str>) -> Result<Value, String> {
    let host = url
        .split_once("://")
        .map_or("", |(_, r)| r.split(['/', ':']).next().unwrap_or(""));
    let kind = match kind {
        Some("private") => {
            if !(url.starts_with("ws://") || url.starts_with("wss://")) || host.is_empty() {
                return Err("a route is a ws:// or wss:// address".into());
            }
            "private"
        }
        Some("public") => match check_manual_route(url)? {
            "private" => {
                return Err(
                    "this is a private network address: add it as a private network".into(),
                );
            }
            k => k,
        },
        _ => check_manual_route(url)?,
    };
    let label = if kind != "private" {
        None
    } else if let Some(n) = network.filter(|n| PRIVATE_NETWORKS.contains(n)) {
        Some(n)
    } else if is_ponte(host) {
        Some("Surge Ponte")
    } else {
        url.contains("://100.").then_some("Tailscale")
    };
    Ok(json!({"type": kind, "url": url, "label": label}))
}

pub fn add_route(
    home: &Path,
    url: &str,
    kind: Option<&str>,
    network: Option<&str>,
) -> Result<Value, String> {
    let route = manual_route(url, kind, network)?;
    let path = home.join("routes.json");
    let mut list = match read_json(&path) {
        Value::Array(a) => a,
        _ => vec![],
    };
    list.retain(|r| r["url"] != url);
    list.push(route.clone());
    write_private(&path, &Value::Array(list).to_string()).map_err(|e| e.to_string())?;
    Ok(route)
}

/// Changes a route added by hand (its address, kind or network), keeping its place in its kind
/// and whether it is turned off. Found routes and Oarlo's tunnel aren't edited.
pub fn edit_route(
    home: &Path,
    url: &str,
    new_url: &str,
    kind: Option<&str>,
    network: Option<&str>,
) -> Result<Value, String> {
    let manual = matches!(read_json(&home.join("routes.json")), Value::Array(a) if a.iter().any(|r| r["url"] == url));
    if !manual {
        return Err(format!("no route added by hand at {url}"));
    }
    manual_route(new_url, kind, network)?; // checked before the old one goes
    remove_route(home, url)?;
    let route = add_route(home, new_url, kind, network)?;
    if new_url != url {
        let mut set = settings(home);
        for key in ["order", "off"] {
            if let Some(list) = set[key].as_array_mut() {
                for u in list.iter_mut().filter(|u| *u == url) {
                    *u = new_url.into();
                }
            }
        }
        write_private(&home.join("settings.json"), &set.to_string()).map_err(|e| e.to_string())?;
    }
    Ok(route)
}

pub fn remove_route(home: &Path, url: &str) -> Result<(), String> {
    let path = home.join("routes.json");
    let Value::Array(mut list) = read_json(&path) else {
        return Err(format!("no route {url}"));
    };
    let before = list.len();
    list.retain(|r| r["url"] != url);
    if list.len() == before {
        return Err(format!("no route {url}"));
    }
    write_private(&path, &Value::Array(list).to_string()).map_err(|e| e.to_string())
}

// ---- devices ----

fn devices_path(home: &Path) -> std::path::PathBuf {
    home.join("devices.json")
}

pub fn devices(home: &Path) -> Vec<Value> {
    match read_json(&devices_path(home)) {
        Value::Array(a) => a,
        _ => vec![],
    }
}

fn save_devices(home: &Path, list: &[Value]) -> io::Result<()> {
    write_private(
        &devices_path(home),
        &Value::Array(list.to_vec()).to_string(),
    )
}

/// Adds (or re-pairs) a device and returns its new credential.
pub fn add_device(home: &Path, id: &str, name: &str) -> io::Result<String> {
    let token = random_hex(32);
    let mut list = devices(home);
    list.retain(|d| d["id"] != id);
    list.push(
        json!({"id": id, "name": name, "token": token, "paired_at": now(), "last_seen": now()}),
    );
    save_devices(home, &list)?;
    Ok(token)
}

pub fn device_token(home: &Path, id: &str) -> Option<String> {
    devices(home)
        .into_iter()
        .find(|d| d["id"] == id)
        .and_then(|d| d["token"].as_str().map(str::to_string))
}

/// Records that a device connected, and its current name.
pub fn touch_device(home: &Path, id: &str, name: Option<&str>) {
    let mut list = devices(home);
    if let Some(d) = list.iter_mut().find(|d| d["id"] == id) {
        d["last_seen"] = now().into();
        if let Some(n) = name.filter(|n| !n.trim().is_empty()) {
            d["name"] = n.into();
        }
        let _ = save_devices(home, &list);
    }
}

/// Removes a device by id or unique id prefix; returns its id.
pub fn revoke_device(home: &Path, key: &str) -> Result<String, String> {
    let mut list = devices(home);
    let hits: Vec<String> = list
        .iter()
        .filter_map(|d| d["id"].as_str())
        .filter(|id| id.starts_with(key))
        .map(str::to_string)
        .collect();
    let id = match hits.as_slice() {
        [one] => one.clone(),
        [] => return Err(format!("no device matching {key}")),
        _ => return Err(format!("{key} matches several devices")),
    };
    list.retain(|d| d["id"] != id.as_str());
    save_devices(home, &list).map_err(|e| e.to_string())?;
    Ok(id)
}

// ---- proofs ----

/// The proof that one side holds a device's credential, over the other side's nonce.
pub fn proof(token: &str, role: &str, nonce: &str) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(token.as_bytes()).expect("any key length works");
    mac.update(format!("oarlo-{role}:{nonce}").as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

pub fn proof_ok(token: &str, role: &str, nonce: &str, given: &str) -> bool {
    let Ok(bytes) = hex::decode(given) else {
        return false;
    };
    let mut mac = Hmac::<Sha256>::new_from_slice(token.as_bytes()).expect("any key length works");
    mac.update(format!("oarlo-{role}:{nonce}").as_bytes());
    mac.verify_slice(&bytes).is_ok()
}

// ---- pairing codes ----

struct Code {
    code: String,
    expires: Instant,
}

/// Open pairing codes: single use, 10 minutes. After 5 wrong tries every open code is
/// dropped and none is issued or taken for a minute.
#[derive(Default)]
pub struct Codes {
    open: Vec<Code>,
    wrong: u32,
    locked_until: Option<Instant>,
}

const LOCKOUT: Duration = Duration::from_secs(60);

impl Codes {
    fn locked(&self) -> bool {
        self.locked_until.is_some_and(|t| t > Instant::now())
    }

    /// The newest open code with over a minute left, or a new one; `None` while locked.
    pub fn current(&mut self) -> Option<(String, u64)> {
        if self.locked() {
            return None;
        }
        let now = Instant::now();
        self.open.retain(|c| c.expires > now);
        if let Some(c) = self
            .open
            .last()
            .filter(|c| c.expires > now + Duration::from_secs(60))
        {
            return Some((c.code.clone(), (c.expires - now).as_secs()));
        }
        let n = u32::from_str_radix(&random_hex(4), 16).unwrap_or(0) % 1_000_000;
        let code = format!("{n:06}");
        self.open.push(Code {
            code: code.clone(),
            expires: now + CODE_TTL,
        });
        Some((code, CODE_TTL.as_secs()))
    }

    /// Takes the code if it is open; wrong ones count toward the lockout.
    pub fn redeem(&mut self, code: &str) -> bool {
        if self.locked() {
            return false;
        }
        self.open.retain(|c| c.expires > Instant::now());
        if let Some(i) = self.open.iter().position(|c| c.code == code.trim()) {
            self.open.remove(i);
            self.wrong = 0;
            return true;
        }
        self.wrong += 1;
        if self.wrong >= CODE_ATTEMPTS {
            self.open.clear();
            self.wrong = 0;
            self.locked_until = Some(Instant::now() + LOCKOUT);
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_are_single_use_and_locked_after_wrong_tries() {
        let mut c = Codes::default();
        let (code, ttl) = c.current().unwrap();
        assert_eq!((code.len(), ttl), (6, 600));
        assert_eq!(c.current().unwrap().0, code, "reused while open");
        assert!(c.redeem(&code));
        assert!(!c.redeem(&code));
        let (code, _) = c.current().unwrap();
        for _ in 0..CODE_ATTEMPTS {
            assert!(!c.redeem("x"));
        }
        assert!(!c.redeem(&code));
        assert!(c.current().is_none(), "locked after wrong tries");
    }

    #[test]
    fn proofs_check_role_and_nonce() {
        let p = proof("secret", "device", "n1");
        assert!(proof_ok("secret", "device", "n1", &p));
        assert!(!proof_ok("secret", "host", "n1", &p));
        assert!(!proof_ok("secret", "device", "n2", &p));
        assert!(!proof_ok("other", "device", "n1", &p));
        assert!(!proof_ok("secret", "device", "n1", "zz"));
    }

    #[test]
    fn devices_pair_touch_and_revoke() {
        let dir = tempfile::tempdir().unwrap();
        let t = add_device(dir.path(), "dev1", "iPhone").unwrap();
        assert_eq!(device_token(dir.path(), "dev1"), Some(t));
        touch_device(dir.path(), "dev1", Some("Baran's iPhone"));
        assert_eq!(devices(dir.path())[0]["name"], "Baran's iPhone");
        assert!(revoke_device(dir.path(), "zzz").is_err());
        assert_eq!(revoke_device(dir.path(), "dev").unwrap(), "dev1");
        assert_eq!(device_token(dir.path(), "dev1"), None);
    }

    #[test]
    fn manual_routes_must_be_encrypted() {
        assert!(check_manual_route("ws://example.com").is_err());
        assert_eq!(
            check_manual_route("wss://oarlo.example.com").unwrap(),
            "tunnel"
        );
        assert_eq!(
            check_manual_route("wss://203.0.113.5:7600").unwrap(),
            "public"
        );
        let dir = tempfile::tempdir().unwrap();
        add_route(dir.path(), "wss://oarlo.example.com", None, None).unwrap();
        assert!(
            routes(dir.path(), &[])
                .iter()
                .any(|r| r["url"] == "wss://oarlo.example.com" && r["type"] == "tunnel")
        );
        assert_eq!(
            check_manual_route("ws://100.82.14.7:7600").unwrap(),
            "private"
        );
        assert_eq!(
            check_manual_route("ws://my-mac.sgponte:7600").unwrap(),
            "private"
        );
        assert!(check_manual_route("ws://.sgponte:7600").is_err());
        assert_eq!(
            add_route(dir.path(), "ws://my-mac.sgponte:7600", None, None).unwrap()["label"],
            "Surge Ponte"
        );
        remove_route(dir.path(), "ws://my-mac.sgponte:7600").unwrap();
        set_route_off(dir.path(), "wss://oarlo.example.com", true).unwrap();
        assert!(routes(dir.path(), &[]).is_empty());
        assert_eq!(route_list(dir.path(), &[])[0]["off"], true);
        remove_route(dir.path(), "wss://oarlo.example.com").unwrap();
        assert!(remove_route(dir.path(), "wss://oarlo.example.com").is_err());
    }

    #[test]
    fn routes_by_kind() {
        let dir = tempfile::tempdir().unwrap();
        // A private network's name is any address there; the user's network names it.
        let r = add_route(
            dir.path(),
            "ws://my-mac:7600",
            Some("private"),
            Some("ZeroTier"),
        )
        .unwrap();
        assert_eq!(
            (r["type"].as_str(), r["label"].as_str()),
            (Some("private"), Some("ZeroTier"))
        );
        assert!(add_route(dir.path(), "ws://oarlo.example.com", Some("public"), None).is_err());
        assert!(add_route(dir.path(), "wss://10.0.0.2:7600", Some("public"), None).is_err());
        add_route(dir.path(), "wss://oarlo.example.com", Some("public"), None).unwrap();
        // Unordered, the nearest kind comes first: private before public.
        let kinds = |dir: &Path| -> Vec<String> {
            route_list(dir, &[])
                .iter()
                .map(|r| r["type"].as_str().unwrap().to_string())
                .collect()
        };
        assert_eq!(kinds(dir.path()), ["private", "tunnel"]);
        // Ordered by the user, across kinds.
        set_setting(
            dir.path(),
            "order",
            json!(["wss://oarlo.example.com", "ws://my-mac:7600"]),
        )
        .unwrap();
        assert_eq!(kinds(dir.path()), ["tunnel", "private"]);
    }

    #[test]
    fn editing_a_route_keeps_its_place_and_switch() {
        let dir = tempfile::tempdir().unwrap();
        add_route(
            dir.path(),
            "ws://a-mac:7600",
            Some("private"),
            Some("ZeroTier"),
        )
        .unwrap();
        add_route(dir.path(), "ws://b-mac:7600", Some("private"), None).unwrap();
        set_setting(
            dir.path(),
            "order",
            json!(["ws://b-mac:7600", "ws://a-mac:7600"]),
        )
        .unwrap();
        set_route_off(dir.path(), "ws://a-mac:7600", true).unwrap();
        let r = edit_route(
            dir.path(),
            "ws://a-mac:7600",
            "ws://my-mac.sgponte:7600",
            Some("private"),
            Some("Surge Ponte"),
        )
        .unwrap();
        assert_eq!(r["label"], "Surge Ponte");
        let list = route_list(dir.path(), &[]);
        let urls: Vec<_> = list.iter().map(|r| r["url"].as_str().unwrap()).collect();
        assert_eq!(urls, ["ws://b-mac:7600", "ws://my-mac.sgponte:7600"]);
        assert_eq!(list[1]["off"], true);
        // A bad address changes nothing.
        assert!(
            edit_route(
                dir.path(),
                "ws://b-mac:7600",
                "http://x",
                Some("private"),
                None
            )
            .is_err()
        );
        assert!(
            route_list(dir.path(), &[])
                .iter()
                .any(|r| r["url"] == "ws://b-mac:7600")
        );
        // Only routes added by hand.
        assert!(
            edit_route(
                dir.path(),
                "ws://192.168.1.2:7600",
                "ws://x:7600",
                None,
                None
            )
            .is_err()
        );
    }

    #[test]
    fn host_id_is_stable() {
        let dir = tempfile::tempdir().unwrap();
        let a = id(dir.path());
        assert_eq!(a.len(), 32);
        assert_eq!(id(dir.path()), a);
    }

    #[test]
    fn classifies_addresses() {
        assert_eq!(
            classify("100.82.14.7".parse().unwrap(), "utun4"),
            ("private", Some("Tailscale"))
        );
        assert_eq!(
            classify("192.168.1.20".parse().unwrap(), "en0"),
            ("lan", None)
        );
        assert_eq!(
            classify("10.147.17.3".parse().unwrap(), "ztabc"),
            ("private", Some("ZeroTier"))
        );
    }
}
