//! The phone's connection: a WebSocket server on localhost and on this machine's
//! Tailscale addresses (never the LAN or 0.0.0.0). The phone presents a token,
//! `ws://<host>:7600/?token=<token>`, that `oarlo pair` prints.
//!
//! Protocol: on connect the phone gets the current sessions and open requests as
//! events, then every event as it happens (`session`, `session_end`, `message`,
//! `pending`, `resolved`). It sends requests as `{"rid": n, "op": ...}` with the ops of
//! `daemon::dispatch`, and each reply carries the same `rid`.
use crate::{daemon, ws};
use serde_json::Value;
use std::{
    fs,
    io::{self, Read},
    net::{IpAddr, SocketAddr, TcpListener},
    os::unix::fs::OpenOptionsExt,
    path::Path,
    thread,
};
use tungstenite::handshake::server::{ErrorResponse, Request, Response};

pub const PORT: u16 = 7600;

/// 127.0.0.1 and every Tailscale IPv4 address of this machine (100.64.0.0/10).
pub fn default_addrs() -> Vec<SocketAddr> {
    let mut out = vec![SocketAddr::from(([127, 0, 0, 1], PORT))];
    out.extend(
        tailscale_ips()
            .into_iter()
            .map(|ip| SocketAddr::new(ip, PORT)),
    );
    out
}

pub fn tailscale_ips() -> Vec<IpAddr> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|i| match i.ip() {
            IpAddr::V4(v4) if v4.octets()[0] == 100 && (64..128).contains(&v4.octets()[1]) => {
                Some(IpAddr::V4(v4))
            }
            _ => None,
        })
        .collect()
}

/// The phone's secret, made on first use and kept in `<home>/token` (mode 600).
pub fn token(home: &Path) -> io::Result<String> {
    let path = home.join("token");
    if let Ok(t) = fs::read_to_string(&path)
        && t.trim().len() >= 32
    {
        return Ok(t.trim().to_string());
    }
    let mut bytes = [0u8; 32];
    fs::File::open("/dev/urandom")?.read_exact(&mut bytes)?;
    let t: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(&path)?;
    io::Write::write_all(&mut f, t.as_bytes())?;
    Ok(t)
}

fn same(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0u8, |acc, (x, y)| acc | (x ^ y))
            == 0
}

fn token_of(req: &Request) -> Option<String> {
    req.uri()
        .query()?
        .split('&')
        .find_map(|kv| kv.strip_prefix("token="))
        .map(str::to_string)
}

/// Starts accepting on `addr` in the background.
pub fn listen(st: daemon::Shared, addr: SocketAddr, token: String) -> io::Result<()> {
    let listener = TcpListener::bind(addr)?;
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let (st, token) = (st.clone(), token.clone());
            thread::spawn(move || {
                let check = |req: &Request, resp: Response| -> Result<Response, ErrorResponse> {
                    match token_of(req) {
                        Some(t) if same(&t, &token) => Ok(resp),
                        _ => {
                            let mut e = ErrorResponse::new(Some("bad token".into()));
                            *e.status_mut() = tungstenite::http::StatusCode::UNAUTHORIZED;
                            Err(e)
                        }
                    }
                };
                let Ok(mut socket) = tungstenite::accept_hdr(stream, check) else {
                    return;
                };
                if socket.get_mut().set_read_timeout(Some(ws::POLL)).is_err() {
                    return;
                }
                let rx = daemon::subscribe(&st);
                st.lock().unwrap().phones += 1;
                let (reply_tx, replies) = std::sync::mpsc::channel::<Value>();
                // Events and replies share the outgoing queue.
                let fwd = reply_tx.clone();
                thread::spawn(move || {
                    for ev in rx {
                        if fwd.send(ev).is_err() {
                            break;
                        }
                    }
                });
                let _ = ws::pump(&mut socket, &replies, |text| {
                    let Ok(req) = serde_json::from_str::<Value>(text) else {
                        return;
                    };
                    let mut reply = daemon::dispatch(&st, &req);
                    reply["rid"] = req["rid"].clone();
                    let _ = reply_tx.send(reply);
                });
                st.lock().unwrap().phones -= 1;
            });
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_is_stable_and_private() {
        let dir = tempfile::tempdir().unwrap();
        let t = token(dir.path()).unwrap();
        assert_eq!(t.len(), 64);
        assert_eq!(token(dir.path()).unwrap(), t);
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(dir.path().join("token"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
    }

    #[test]
    fn compares_tokens() {
        assert!(same("abc", "abc"));
        assert!(!same("abc", "abd"));
        assert!(!same("abc", "ab"));
    }
}
