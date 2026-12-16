//! Setting the bridge up on this computer: the pairing address for the phone, the
//! Claude Code plugin, and pointing the ChatGPT desktop app at the shared Codex
//! app-server. Used by the `oarlo` CLI and the desktop app.
use crate::{ipc, server};
use std::{
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::Duration,
};

/// What the phone connects with: the Tailscale addresses first, then localhost.
pub struct Pairing {
    pub remote: Vec<String>,
    pub local: String,
    /// `oarlo://pair?url=<best address>`, the QR code's content.
    pub link: String,
}

pub fn pairing() -> Result<Pairing, String> {
    let token = server::token(&ipc::home()).map_err(|e| e.to_string())?;
    let remote: Vec<String> = server::tailscale_ips()
        .iter()
        .map(|ip| format!("ws://{ip}:{}/?token={token}", server::PORT))
        .collect();
    let local = format!("ws://127.0.0.1:{}/?token={token}", server::PORT);
    let link = format!(
        "oarlo://pair?url={}",
        encode(remote.first().unwrap_or(&local))
    );
    Ok(Pairing {
        remote,
        local,
        link,
    })
}

/// The QR code of `text` as rows of `'1'` (dark) and `'0'`, without a quiet zone.
pub fn qr_rows(text: &str) -> Result<Vec<String>, String> {
    let code = qrcode::QrCode::new(text.as_bytes()).map_err(|e| e.to_string())?;
    let width = code.width();
    let cells: String = code
        .to_colors()
        .iter()
        .map(|c| if *c == qrcode::Color::Dark { '1' } else { '0' })
        .collect();
    Ok(cells
        .as_bytes()
        .chunks(width)
        .map(|r| String::from_utf8_lossy(r).into_owned())
        .collect())
}

/// The QR code of `text` for a terminal.
pub fn qr_text(text: &str) -> Result<String, String> {
    let code = qrcode::QrCode::new(text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(code
        .render::<qrcode::render::unicode::Dense1x2>()
        .quiet_zone(true)
        .build())
}

/// Percent-encodes everything but URL-safe characters, for a query value.
fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// The plugin's hooks run `$HOME/.oarlo/bin/oarlo` (and do nothing without it).
pub fn bin_link() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME").ok_or("HOME is not set")?;
    Ok(PathBuf::from(home).join(".oarlo/bin/oarlo"))
}

/// The `oarlo` CLI the hooks should run: the linked one, else this checkout's build.
pub fn find_cli() -> Option<PathBuf> {
    let checkout = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let candidates = [
        bin_link().ok(),
        Some(checkout.join("target/release/oarlo")),
        Some(checkout.join("target/debug/oarlo")),
    ];
    // A link counts only while it leads to a real binary.
    candidates
        .into_iter()
        .flatten()
        .find_map(|p| p.canonicalize().ok().filter(|p| p.is_file()))
}

/// Where the plugin is installed from: this checkout in a dev build, else GitHub.
fn plugin_source() -> String {
    let checkout = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    match checkout.join(".claude-plugin/marketplace.json").exists() {
        true => checkout
            .canonicalize()
            .map_or("baranwang/oarlo".into(), |p| p.display().to_string()),
        false => "baranwang/oarlo".into(),
    }
}

fn claude(config_dir: Option<&str>, args: &[&str]) -> Result<(), String> {
    let mut cmd = Command::new("claude");
    cmd.arg("plugin").args(args).stdout(Stdio::null());
    if let Some(dir) = config_dir {
        cmd.env("CLAUDE_CONFIG_DIR", dir);
    }
    let out = cmd
        .output()
        .map_err(|e| format!("cannot run `claude` ({e}); is Claude Code installed?"))?;
    if out.status.success() {
        Ok(())
    } else {
        let why = String::from_utf8_lossy(&out.stderr);
        Err(format!(
            "`claude plugin {}` failed: {}",
            args.join(" "),
            why.trim()
        ))
    }
}

/// Links `cli` where the hooks look for it and installs the plugin into Claude Code
/// (`config_dir`: a CLAUDE_CONFIG_DIR, as the desktop app's; `from`: marketplace source).
pub fn install(config_dir: Option<&str>, from: Option<&str>, cli: &Path) -> Result<(), String> {
    let link = bin_link()?;
    std::fs::create_dir_all(link.parent().unwrap()).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&link);
    std::os::unix::fs::symlink(cli, &link)
        .map_err(|e| format!("cannot link {}: {e}", link.display()))?;
    let source = from.map_or_else(plugin_source, str::to_string);
    claude(
        config_dir,
        &[
            "install",
            "oarlo",
            "--marketplace",
            &source,
            "--scope",
            "user",
        ],
    )
}

pub fn uninstall(config_dir: Option<&str>) -> Result<(), String> {
    claude(config_dir, &["uninstall", "oarlo@oarlo", "--scope", "user"])?;
    claude(config_dir, &["marketplace", "remove", "oarlo"])?;
    match std::fs::remove_file(bin_link()?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

const CHATGPT: &str = "/Applications/ChatGPT.app";

fn quiet_ok(c: &mut Command) -> bool {
    c.stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}

fn chatgpt_running() -> bool {
    quiet_ok(Command::new("pgrep").args(["-f", &format!("^{CHATGPT}/Contents/MacOS/ChatGPT$")]))
}

/// Whether the ChatGPT desktop app runs its own private app-server (not the shared one).
pub fn chatgpt_private() -> bool {
    quiet_ok(Command::new("pgrep").args([
        "-f",
        &format!("^{CHATGPT}/Contents/Resources/codex-cli/.*app-server"),
    ]))
}

/// The ChatGPT desktop app normally runs its own private app-server; pointed at Codex's
/// managed daemon instead, its threads are the ones the bridge sees. This uses the
/// app's CODEX_APP_SERVER_WS_URL variable, which is not a documented setting.
/// Refuses while a Codex thread was active in the last 5 minutes unless `force`.
pub fn codex_desktop(force: bool) -> Result<(), String> {
    let home = std::env::var("HOME").map_err(|_| "HOME is not set")?;
    if !force && codex_busy(&Path::new(&home).join(".codex/sessions")) {
        return Err("a Codex thread was active in the last 5 minutes; restarting ChatGPT could interrupt it. Try again when it is done.".into());
    }
    if !quiet_ok(Command::new("codex").args(["app-server", "daemon", "start"])) {
        return Err("`codex app-server daemon start` failed; is the Codex CLI installed?".into());
    }
    if chatgpt_running() {
        quiet_ok(Command::new("osascript").args(["-e", "tell application \"ChatGPT\" to quit"]));
        for _ in 0..40 {
            if !chatgpt_running() {
                break;
            }
            thread::sleep(Duration::from_millis(500));
        }
        if chatgpt_running() {
            return Err("ChatGPT did not quit; quit it yourself and try again".into());
        }
    }
    let url = format!(
        "CODEX_APP_SERVER_WS_URL=ws+unix://localhost{home}/.codex/app-server-control/app-server-control.sock:/rpc"
    );
    if !quiet_ok(Command::new("open").args(["-a", CHATGPT, "--env", &url])) {
        return Err("could not open ChatGPT".into());
    }
    Ok(())
}

/// Whether any Codex rollout file was written in the last 5 minutes.
fn codex_busy(dir: &Path) -> bool {
    let recent = |p: &Path| {
        std::fs::metadata(p)
            .and_then(|m| m.modified())
            .is_ok_and(|t| t.elapsed().is_ok_and(|a| a.as_secs() < 300))
    };
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            let p = e.path();
            if p.is_dir() {
                stack.push(p);
            } else if recent(&p) {
                return true;
            }
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn qr_rows_are_square_bits() {
        let rows = qr_rows("oarlo://pair?url=x").unwrap();
        assert!(rows.len() >= 21);
        assert!(
            rows.iter()
                .all(|r| r.len() == rows.len() && r.bytes().all(|b| b == b'0' || b == b'1'))
        );
        // The top-left finder pattern starts with seven dark cells.
        assert!(rows[0].starts_with("1111111"));
    }

    #[test]
    fn encodes_query_values() {
        assert_eq!(
            encode("ws://a:1/?token=f"),
            "ws%3A%2F%2Fa%3A1%2F%3Ftoken%3Df"
        );
    }
}
