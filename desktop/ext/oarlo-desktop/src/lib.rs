//! The desktop app's Rust: it runs the bridge daemon inside the app and gives the
//! tray panel the bridge's state and its setup actions, as JSON.
use nsh_core::prelude::*;
use oarlo::{daemon, ipc, setup};
use serde_json::{Value, json};
use std::{os::unix::net::UnixStream, thread, time::Duration};

/// The bridge, from the tray panel.
#[module]
pub struct Bridge;

#[module]
impl Bridge {
    /// Starts the daemon in this app; resolves "started", or "external" when an
    /// `oarlo daemon` already runs (the app then shows and drives that one).
    pub async fn start() -> Result<String, String> {
        blocking(start).await.map_err(|e| e.to_string())?
    }

    /// Runs `op` with a JSON `body` and resolves its JSON result.
    pub async fn request(op: String, body: String) -> Result<String, String> {
        blocking(move || {
            let body: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
            dispatch(&op, &body).map(|v| v.to_string())
        })
        .await
        .map_err(|e| e.to_string())?
    }
}

#[native_module("oarlo-desktop")]
fn native(registry: &mut Registry) {
    registry.module::<Bridge>();
}

fn running() -> bool {
    UnixStream::connect(ipc::socket_path()).is_ok()
}

fn start() -> Result<String, String> {
    if running() {
        return Ok("external".into());
    }
    let sock = ipc::socket_path();
    thread::spawn(move || {
        if let Err(e) = daemon::serve(&sock, daemon::Options::from_env()) {
            eprintln!("oarlo: daemon stopped: {e}");
        }
    });
    for _ in 0..50 {
        if running() {
            return Ok("started".into());
        }
        thread::sleep(Duration::from_millis(100));
    }
    Err("the bridge did not start; see the app's log".into())
}

fn bridge(op: &str) -> Result<Value, String> {
    let reply = ipc::request(&ipc::socket_path(), &json!({"op": op})).map_err(|e| e.to_string())?;
    match reply["error"].as_str() {
        Some(e) => Err(e.into()),
        None => Ok(reply),
    }
}

fn dispatch(op: &str, body: &Value) -> Result<Value, String> {
    match op {
        // Everything the panel shows, in one poll.
        "state" => {
            let status = bridge("status").ok();
            let sessions = bridge("sessions")
                .map(|r| r["sessions"].clone())
                .unwrap_or(json!([]));
            // A pairing code stays the same across polls until it is used or nearly expires.
            let pairing = bridge("pair_code").ok().map(|p| {
                let link = p["link"].as_str().unwrap_or("");
                json!({"link": link, "code": p["code"], "routes": p["host"]["routes"],
                       "qr": setup::qr_rows(link).unwrap_or_default()})
            });
            let devices = bridge("devices").map(|r| r["devices"].clone()).unwrap_or(json!([]));
            Ok(json!({
                "running": status.is_some(),
                "status": status,
                "sessions": sessions,
                "pairing": pairing,
                "devices": devices,
                "plugin": setup::bin_link().is_ok_and(|l| l.exists()),
                "cli": setup::find_cli().map(|p| p.display().to_string()),
                "chatgpt_private": setup::chatgpt_private(),
            }))
        }
        "install" => {
            let cli = setup::find_cli().ok_or(
                "the `oarlo` command was not found; build it with `cargo build -p oarlo` in the Oarlo checkout",
            )?;
            setup::install(body["configDir"].as_str(), None, &cli)?;
            Ok(json!({"ok": true}))
        }
        "revoke" => {
            let r = ipc::request(&ipc::socket_path(), &json!({"op": "revoke", "device": body["device"]}))
                .map_err(|e| e.to_string())?;
            r["error"].as_str().map_or(Ok(r.clone()), |e| Err(e.into()))
        }
        "codex_desktop" => {
            setup::codex_desktop(body["force"] == true)?;
            Ok(json!({"ok": true}))
        }
        _ => Err(format!("unknown op {op}")),
    }
}
