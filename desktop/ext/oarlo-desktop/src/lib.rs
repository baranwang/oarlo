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

    /// Whether this host draws the system's own controls (src/controls.rs): macOS.
    pub fn native_controls() -> bool {
        cfg!(target_os = "macos")
    }

    /// Shows the app in the Dock (and the app switcher) while a window of it is open, and
    /// takes it out again: a menu bar app (nsh.json `activationPolicy: "accessory"`) the rest of
    /// the time. macOS only; elsewhere nothing.
    pub async fn set_dock_icon(show: bool) {
        let _ = run_on_main_thread(move || {
            #[cfg(target_os = "macos")]
            {
                use objc2_app_kit::{NSApplication, NSApplicationActivationPolicy};
                let mtm = objc2::MainThreadMarker::new().expect("main thread");
                let app = NSApplication::sharedApplication(mtm);
                // `nsh run`'s host has no bundle: its icon is one set at launch, which a Dock tile made
                // by the policy change does not take (it shows the executable's), so set it again.
                let icon = app.applicationIconImage();
                app.setActivationPolicy(if show { NSApplicationActivationPolicy::Regular } else { NSApplicationActivationPolicy::Accessory });
                // SAFETY: the setter is unsafe only because it might not take `None`; this passes an image.
                if let Some(icon) = icon.filter(|_| show) {
                    unsafe { app.setApplicationIconImage(Some(&icon)) };
                }
                if show {
                    // A policy turned regular leaves the app behind the others until activated.
                    #[allow(deprecated)]
                    app.activateIgnoringOtherApps(true);
                }
            }
            let _ = show;
        })
        .await;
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

#[cfg(target_os = "macos")]
mod controls;

/// The system's own controls on macOS (`oarlo.switch`, `oarlo.popup`, `oarlo.button`).
#[native_components(macos)]
fn components(components: &nsh_platform_macos::Components) {
    controls::register(components);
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
        // Everything the menu bar and the window show, in one poll; the pairing code only
        // while the pairing panel is open (`{"pairing": true}`), so no code stays open idle.
        "state" => {
            let status = bridge("status").ok();
            let pairing = (body["pairing"] == true)
                .then(|| bridge("pair_code").ok())
                .flatten()
                .map(|mut p| {
                    p["qr"] =
                        json!(setup::qr_rows(p["link"].as_str().unwrap_or("")).unwrap_or_default());
                    p
                });
            let routes = bridge("routes").unwrap_or(json!({"routes": [], "tailscale": false}));
            Ok(json!({
                "running": status.is_some(),
                "status": status,
                "devices": bridge("devices").map(|r| r["devices"].clone()).unwrap_or(json!([])),
                "routes": routes["routes"],
                "tailscale_installed": routes["tailscale"],
                "sessions": bridge("agents").ok(),
                "pairing": pairing,
                "agents": setup::agents(),
                "cli": setup::find_cli().map(|p| p.display().to_string()),
            }))
        }
        "install" => {
            let cli = setup::find_cli().ok_or(
                "the `oarlo` command was not found; build it with `cargo build -p oarlo` in the Oarlo checkout",
            )?;
            setup::install(body["configDir"].as_str(), None, &cli)?;
            Ok(json!({"ok": true}))
        }
        "uninstall_plugin" => {
            setup::uninstall(body["configDir"].as_str())?;
            Ok(json!({"ok": true}))
        }
        "codex_desktop" => {
            setup::codex_desktop(body["force"] == true)?;
            Ok(json!({"ok": true}))
        }
        // "Uninstall Oarlo…": the plugin, every pairing and the host's settings.
        "uninstall_all" => {
            let _ = setup::uninstall(None);
            let _ = bridge("reset_credentials");
            let home = ipc::home();
            for f in [
                "devices.json",
                "routes.json",
                "settings.json",
                "tunnel.json",
                "activity.jsonl",
                "host.json",
            ] {
                let _ = std::fs::remove_file(home.join(f));
            }
            Ok(json!({"ok": true}))
        }
        // Everything else is the daemon's: routes, devices, service, port, tunnel, activity.
        _ => {
            let mut req = if body.is_object() {
                body.clone()
            } else {
                json!({})
            };
            req["op"] = op.into();
            let reply = ipc::request(&ipc::socket_path(), &req).map_err(|e| e.to_string())?;
            match reply["error"].as_str() {
                Some(e) => Err(e.into()),
                None => Ok(reply),
            }
        }
    }
}
