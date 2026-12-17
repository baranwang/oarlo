//! The tunnel route: a Cloudflare Tunnel that reaches this host from anywhere at a
//! `wss://` address. docs/design/desktop.md §5.3.
//!
//! `tunnel.json` under the bridge home: `{"url": "wss://oarlo.example.com", "token": "…",
//! "account": "…", "tunnel": "…", "zone": "…", "dns": "…"}`. With a token, Oarlo runs
//! `cloudflared` itself and restarts it when it exits; without one it only records the
//! address and the user runs the tunnel.
//!
//! Setting one up from a Cloudflare account takes an API token the user creates from a
//! template link with the permissions filled in (`token_link`): Oarlo then lists the
//! account's domains, creates the tunnel, routes it to the device server, adds the DNS
//! record and starts `cloudflared` with the tunnel's own token. The API token is not kept.
//! (The design's sign-in with Cloudflare OAuth needs an OAuth app of Oarlo's own,
//! registered with Cloudflare and a verified domain: not available yet.)
//!
//! HTTP goes through `curl`, which every Mac, Windows 10+ and most Linux hosts have.
use crate::host;
use serde_json::{Value, json};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::{Child, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};

const API: &str = "https://api.cloudflare.com/client/v4";

/// Creates an API token with Cloudflare Tunnel edit, DNS edit and zone read, named "Oarlo".
pub const TOKEN_LINK: &str = "https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22argotunnel%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22dns%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22zone%22%2C%22type%22%3A%22read%22%7D%5D&accountId=%2A&zoneId=all&name=Oarlo";

fn path(home: &Path) -> PathBuf {
    home.join("tunnel.json")
}

pub fn config(home: &Path) -> Value {
    fs::read_to_string(path(home))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or(Value::Null)
}

fn save(home: &Path, v: &Value) -> Result<(), String> {
    let p = path(home);
    let tmp = p.with_extension("tmp");
    let mut f = crate::ipc::private_file()
        .write(true)
        .create(true)
        .truncate(true)
        .open(&tmp)
        .map_err(|e| e.to_string())?;
    f.write_all(v.to_string().as_bytes())
        .map_err(|e| e.to_string())?;
    fs::rename(tmp, p).map_err(|e| e.to_string())
}

/// The tunnel as a route, when one is set up.
pub fn route(home: &Path) -> Option<Value> {
    let c = config(home);
    let url = c["url"].as_str()?;
    Some(
        json!({"type": "tunnel", "url": url, "label": "Cloudflare", "managed": c["token"].is_string()}),
    )
}

/// `https://oarlo.example.com` or `oarlo.example.com` → `wss://oarlo.example.com`.
pub fn normalize(addr: &str) -> Result<String, String> {
    let a = addr.trim().trim_end_matches('/');
    let rest = if let Some(r) = a
        .strip_prefix("https://")
        .or_else(|| a.strip_prefix("wss://"))
    {
        r
    } else if a.starts_with("http://") || a.starts_with("ws://") {
        return Err("tunnels must use an encrypted connection (https)".into());
    } else {
        a
    };
    if rest.is_empty() || rest.contains(char::is_whitespace) || !rest.contains('.') {
        return Err("that isn't a host name".into());
    }
    Ok(format!("wss://{rest}"))
}

/// Records a tunnel: its address and, optionally, the token `cloudflared` runs with.
pub fn add(home: &Path, url: &str, token: Option<&str>) -> Result<Value, String> {
    let url = normalize(url)?;
    let mut c = json!({"url": url});
    if let Some(t) = token.map(str::trim).filter(|t| !t.is_empty()) {
        c["token"] = t.into();
    }
    save(home, &c)?;
    Ok(c)
}

pub fn remove(home: &Path) -> Result<(), String> {
    match fs::remove_file(path(home)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err("no tunnel is set up".into()),
        Err(e) => Err(e.to_string()),
    }
}

/// Does a `ws://`/`wss://` address answer a WebSocket handshake? (101 from `curl`.)
pub fn probe(url: &str) -> bool {
    let http = url
        .replacen("wss://", "https://", 1)
        .replacen("ws://", "http://", 1);
    crate::ipc::command("curl")
        .args([
            "-s",
            "-o",
            if cfg!(windows) { "NUL" } else { "/dev/null" },
            "-w",
            "%{http_code}",
            "--max-time",
            "6",
            "-H",
            "Connection: Upgrade",
            "-H",
            "Upgrade: websocket",
            "-H",
            "Sec-WebSocket-Version: 13",
            "-H",
            "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
            &http,
        ])
        .output()
        .is_ok_and(|o| String::from_utf8_lossy(&o.stdout).trim() == "101")
}

pub fn cloudflared() -> Option<PathBuf> {
    [
        "/opt/homebrew/bin/cloudflared",
        "/usr/local/bin/cloudflared",
        "/usr/bin/cloudflared",
    ]
    .iter()
    .map(PathBuf::from)
    .find(|p| p.is_file())
    .or_else(|| host::on_path("cloudflared").then(|| PathBuf::from("cloudflared")))
}

/// How the tunnel is doing, for the bridge's status.
#[derive(Default, Clone)]
pub struct Health {
    pub configured: bool,
    /// `cloudflared` is running under Oarlo.
    pub running: bool,
    /// The address answered the last check.
    pub ok: Option<bool>,
    pub error: Option<String>,
}

/// Keeps `cloudflared` running for a tunnel with a token, and checks the address every minute.
pub fn supervise(home: PathBuf, health: Arc<Mutex<Health>>) {
    thread::spawn(move || {
        let mut child: Option<(Child, String)> = None;
        let mut last_probe: Option<Instant> = None;
        loop {
            let c = config(&home);
            let token = c["token"].as_str().map(str::to_string);
            // Stop a child whose token changed or went away.
            if let Some((ch, t)) = &mut child
                && (token.as_deref() != Some(t.as_str()) || ch.try_wait().ok().flatten().is_some())
            {
                let _ = ch.kill();
                let _ = ch.wait();
                child = None;
            }
            let mut err = None;
            if let (None, Some(t)) = (&child, &token) {
                match cloudflared() {
                    None => err = Some("cloudflared_missing".to_string()),
                    Some(bin) => match crate::ipc::command(bin)
                        .args(["tunnel", "--no-autoupdate", "run", "--token", t])
                        .stdin(Stdio::null())
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .spawn()
                    {
                        Ok(ch) => child = Some((ch, t.clone())),
                        Err(e) => err = Some(e.to_string()),
                    },
                }
            }
            let url = c["url"].as_str().map(str::to_string);
            let due = last_probe.is_none_or(|t| t.elapsed() > Duration::from_secs(60));
            let ok = match (&url, due) {
                (Some(u), true) => {
                    last_probe = Some(Instant::now());
                    Some(probe(u))
                }
                _ => None,
            };
            {
                let mut h = health.lock().unwrap();
                h.configured = url.is_some();
                h.running = child.is_some();
                if url.is_none() {
                    h.ok = None;
                    last_probe = None;
                } else if ok.is_some() {
                    h.ok = ok;
                }
                if err.is_some() || url.is_none() {
                    h.error = err;
                }
            }
            thread::sleep(Duration::from_secs(5));
        }
    });
}

/// Asks the next check to run now (after a change, or "Check again").
pub fn recheck(health: &Arc<Mutex<Health>>) {
    let mut h = health.lock().unwrap();
    h.ok = None;
}

// ---- Cloudflare API ----

fn cf(token: &str, method: &str, path: &str, body: Option<&Value>) -> Result<Value, String> {
    let mut cmd = crate::ipc::command("curl");
    cmd.args([
        "-s",
        "--max-time",
        "20",
        "-X",
        method,
        "-H",
        "Content-Type: application/json",
        "-H",
        "@-",
    ])
    .arg(format!("{API}{path}"));
    if let Some(b) = body {
        cmd.args(["--data", &b.to_string()]);
    }
    let mut ch = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("curl: {e}"))?;
    // The token goes in on stdin so it never shows in the process list.
    ch.stdin
        .take()
        .unwrap()
        .write_all(format!("Authorization: Bearer {token}\n").as_bytes())
        .map_err(|e| e.to_string())?;
    let out = ch.wait_with_output().map_err(|e| e.to_string())?;
    let v: Value =
        serde_json::from_slice(&out.stdout).map_err(|_| "Cloudflare did not answer".to_string())?;
    if v["success"] != true {
        let msg = v["errors"][0]["message"]
            .as_str()
            .unwrap_or("Cloudflare refused the request");
        return Err(msg.to_string());
    }
    Ok(v["result"].clone())
}

/// The domains the API token can use: `[{"id", "name", "account"}]`.
pub fn zones(token: &str) -> Result<Value, String> {
    let r = cf(token, "GET", "/zones?per_page=50&status=active", None)?;
    Ok(Value::Array(
        r.as_array()
            .into_iter()
            .flatten()
            .map(|z| json!({"id": z["id"], "name": z["name"], "account": z["account"]["id"]}))
            .collect(),
    ))
}

/// One step of creating a tunnel, so the app can show progress: `create`, `dns`, `start`.
pub fn setup_step(home: &Path, step: &str, req: &Value) -> Result<Value, String> {
    let token = req["api_token"].as_str().unwrap_or("");
    let port = host::port(home);
    match step {
        "create" => {
            let (Some(zone), Some(zone_name), Some(account)) = (
                req["zone"].as_str(),
                req["zone_name"].as_str(),
                req["account"].as_str(),
            ) else {
                return Err("a domain is required".into());
            };
            let sub = req["subdomain"]
                .as_str()
                .unwrap_or("oarlo")
                .trim()
                .trim_matches('.');
            if sub.is_empty()
                || !sub
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.')
            {
                return Err("the subdomain can use letters, digits and dashes".into());
            }
            let hostname = format!("{sub}.{zone_name}");
            let name = format!("Oarlo {}", host::name(home));
            let t = cf(
                token,
                "POST",
                &format!("/accounts/{account}/cfd_tunnel"),
                Some(&json!({"name": name, "config_src": "cloudflare"})),
            )?;
            let id = t["id"]
                .as_str()
                .ok_or("Cloudflare gave no tunnel id")?
                .to_string();
            cf(
                token,
                "PUT",
                &format!("/accounts/{account}/cfd_tunnel/{id}/configurations"),
                Some(&json!({"config": {"ingress": [
                    {"hostname": hostname, "service": format!("http://localhost:{port}")},
                    {"service": "http_status:404"}
                ]}})),
            )?;
            let run_token = cf(
                token,
                "GET",
                &format!("/accounts/{account}/cfd_tunnel/{id}/token"),
                None,
            )?;
            let run_token = run_token
                .as_str()
                .ok_or("Cloudflare gave no tunnel token")?;
            // Saved now so a failure later leaves something to retry or remove; no url yet.
            save(
                home,
                &json!({"pending": format!("wss://{hostname}"), "token": run_token, "account": account, "tunnel": id, "zone": zone, "hostname": hostname}),
            )?;
            Ok(json!({"tunnel": id, "hostname": hostname, "name": name}))
        }
        "dns" => {
            let c = config(home);
            let (Some(zone), Some(hostname), Some(id)) = (
                c["zone"].as_str(),
                c["hostname"].as_str(),
                c["tunnel"].as_str(),
            ) else {
                return Err("create the tunnel first".into());
            };
            let r = cf(
                token,
                "POST",
                &format!("/zones/{zone}/dns_records"),
                Some(
                    &json!({"type": "CNAME", "name": hostname, "content": format!("{id}.cfargotunnel.com"), "proxied": true, "comment": "Oarlo"}),
                ),
            )?;
            let mut c = c.clone();
            c["dns"] = r["id"].clone();
            save(home, &c)?;
            Ok(json!({"hostname": hostname}))
        }
        "start" => {
            let mut c = config(home);
            let url = c["pending"]
                .as_str()
                .map(str::to_string)
                .ok_or("create the tunnel first")?;
            if cloudflared().is_none() {
                return Err("cloudflared_missing".into());
            }
            c["url"] = url.clone().into();
            if let Value::Object(m) = &mut c {
                m.remove("pending");
            }
            save(home, &c)?;
            Ok(json!({"url": url}))
        }
        _ => Err(format!("unknown step {step}")),
    }
}

/// Waits up to `secs` for the tunnel's address to answer.
pub fn wait_connected(url: &str, secs: u64) -> bool {
    let until = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < until {
        if probe(url) {
            return true;
        }
        thread::sleep(Duration::from_secs(2));
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tunnels_are_encrypted_host_names() {
        assert_eq!(
            normalize("https://oarlo.example.com/").unwrap(),
            "wss://oarlo.example.com"
        );
        assert_eq!(
            normalize("oarlo.example.com").unwrap(),
            "wss://oarlo.example.com"
        );
        assert!(normalize("http://oarlo.example.com").is_err());
        assert!(normalize("oarlo").is_err());
        let dir = tempfile::tempdir().unwrap();
        add(dir.path(), "oarlo.example.com", Some(" eyJ ")).unwrap();
        assert_eq!(config(dir.path())["token"], "eyJ");
        assert_eq!(route(dir.path()).unwrap()["url"], "wss://oarlo.example.com");
        remove(dir.path()).unwrap();
        assert!(route(dir.path()).is_none());
    }
}
