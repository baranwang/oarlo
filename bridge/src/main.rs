use oarlo_bridge::{daemon, hook, ipc, server};
use serde_json::{Map, Value, json};
use std::{
    io::{BufRead, BufReader, Write},
    os::unix::net::UnixStream,
    path::{Path, PathBuf},
    process::{Command, exit},
};

const USAGE: &str = "usage: oarlo-bridge <command>
  daemon                           run the bridge daemon (Claude, Codex and the phone server)
  pair                             show the QR code and address the phone app connects with
  codex-desktop [--force]          relaunch the ChatGPT desktop app on the shared Codex
                                   app-server, so the bridge sees its threads (unofficial)
  install [--config-dir D] [--from S]
                                   link this binary into ~/.oarlo/bin and install the Oarlo
                                   plugin into Claude Code (D: a CLAUDE_CONFIG_DIR such as the
                                   desktop app's; S: marketplace source, default this checkout
                                   or baranwang/oarlo)
  uninstall [--config-dir D]       remove the plugin and the link
  hook                             Claude Code hook command (reads the hook JSON on stdin)
  sessions | pending               list sessions / open requests, questions and plans
  watch                            stream events as JSON lines until interrupted
  answer <id> allow                approve a request or a plan
  answer <id> deny [reason]        deny a request, decline a question, reject a plan
  answer <id> pick <Q>=<label>…    answer a question (join multi-select labels with commas)
  send [--queue] <session> <text>  send a message (id prefix is enough); --queue waits for
                                   the running turn to end instead of joining it
  stop <session>                   stop the running turn
  history <session> [n]            last n chat items of a session (default 50)";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Err(e) = run(&args) {
        eprintln!("oarlo-bridge: {e}");
        exit(1);
    }
}

fn run(args: &[String]) -> Result<(), String> {
    let arg = |i: usize| args.get(i).map(String::as_str);
    match arg(0) {
        Some("daemon") => daemon::serve(&ipc::socket_path(), daemon::Options::from_env())
            .map_err(|e| e.to_string()),
        Some("pair") => pair(),
        Some("codex-desktop") => codex_desktop(arg(1) == Some("--force")),
        Some("hook") => {
            hook::run();
            Ok(())
        }
        Some("install") => install(&args[1..]),
        Some("uninstall") => uninstall(&args[1..]),
        Some("sessions") => call(json!({"op": "sessions"})),
        Some("pending") => call(json!({"op": "pending"})),
        Some("watch") => watch(),
        Some("answer") => {
            let id: u64 = arg(1)
                .and_then(|s| s.parse().ok())
                .ok_or("answer needs a request id")?;
            let answer = match arg(2) {
                Some("allow") => json!({"allow": true}),
                Some("deny") => json!({"deny": arg(3)}),
                Some("pick") => {
                    let mut m = Map::new();
                    for pair in &args[3.min(args.len())..] {
                        let (q, a) = pair
                            .rsplit_once('=')
                            .ok_or("pick needs <question>=<label> pairs")?;
                        m.insert(q.into(), a.into());
                    }
                    json!({"answers": m})
                }
                _ => return Err(USAGE.into()),
            };
            call(json!({"op": "answer", "id": id, "answer": answer}))
        }
        Some("send") => {
            let queue = arg(1) == Some("--queue");
            match &args[1 + usize::from(queue)..] {
                [session, text @ ..] if !text.is_empty() => call(
                    json!({"op": "send", "session": session, "text": text.join(" "), "wait": queue}),
                ),
                _ => Err(USAGE.into()),
            }
        }
        Some("stop") => call(json!({"op": "stop", "session": arg(1).ok_or(USAGE)?})),
        Some("history") => {
            let session = arg(1).ok_or(USAGE)?;
            let limit: u64 = arg(2).and_then(|s| s.parse().ok()).unwrap_or(50);
            call(json!({"op": "history", "session": session, "limit": limit}))
        }
        _ => Err(USAGE.into()),
    }
}

fn daemon_error(e: std::io::Error) -> String {
    format!("cannot reach the daemon ({e}); start it with `oarlo-bridge daemon`")
}

fn call(req: Value) -> Result<(), String> {
    let reply = ipc::request(&ipc::socket_path(), &req).map_err(daemon_error)?;
    if let Some(e) = reply["error"].as_str() {
        return Err(e.into());
    }
    println!("{reply:#}");
    Ok(())
}

fn watch() -> Result<(), String> {
    let mut conn = UnixStream::connect(ipc::socket_path()).map_err(daemon_error)?;
    writeln!(conn, "{}", json!({"op": "subscribe"})).map_err(|e| e.to_string())?;
    for line in BufReader::new(conn).lines() {
        println!("{}", line.map_err(|e| e.to_string())?);
    }
    Ok(())
}

/// `--name value` from the arguments of install/uninstall.
fn flag<'a>(args: &'a [String], name: &str) -> Result<Option<&'a str>, String> {
    match args.iter().position(|a| a == name) {
        None => Ok(None),
        Some(i) => args
            .get(i + 1)
            .map(|s| Some(s.as_str()))
            .ok_or(format!("{name} needs a value")),
    }
}

/// The plugin's hooks run `$HOME/.oarlo/bin/oarlo-bridge` (and do nothing without it).
fn bin_link() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME").ok_or("HOME is not set")?;
    Ok(PathBuf::from(home).join(".oarlo/bin/oarlo-bridge"))
}

fn claude(config_dir: Option<&str>, args: &[&str]) -> Result<(), String> {
    let mut cmd = Command::new("claude");
    cmd.arg("plugin").args(args);
    if let Some(dir) = config_dir {
        cmd.env("CLAUDE_CONFIG_DIR", dir);
    }
    let status = cmd
        .status()
        .map_err(|e| format!("cannot run `claude` ({e}); is Claude Code installed?"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("`claude plugin {}` failed", args.join(" ")))
    }
}

fn install(args: &[String]) -> Result<(), String> {
    let config_dir = flag(args, "--config-dir")?;
    // A dev build installs the plugin from its own checkout.
    let checkout = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let source = match flag(args, "--from")? {
        Some(s) => s.to_string(),
        None if checkout.join(".claude-plugin/marketplace.json").exists() => checkout
            .canonicalize()
            .map_err(|e| e.to_string())?
            .display()
            .to_string(),
        None => "baranwang/oarlo".into(),
    };

    let link = bin_link()?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(link.parent().unwrap()).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&link);
    std::os::unix::fs::symlink(&exe, &link)
        .map_err(|e| format!("cannot link {}: {e}", link.display()))?;
    println!("linked {} -> {}", link.display(), exe.display());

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
    )?;
    println!(
        "Start `oarlo-bridge daemon`, then open a new Claude session: running sessions load the plugin on their next start."
    );
    Ok(())
}

fn uninstall(args: &[String]) -> Result<(), String> {
    let config_dir = flag(args, "--config-dir")?;
    claude(config_dir, &["uninstall", "oarlo@oarlo", "--scope", "user"])?;
    claude(config_dir, &["marketplace", "remove", "oarlo"])?;
    let link = bin_link()?;
    match std::fs::remove_file(&link) {
        Ok(()) => println!("removed {}", link.display()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(format!("cannot remove {}: {e}", link.display())),
    }
    Ok(())
}

fn pair() -> Result<(), String> {
    let token = server::token(&ipc::home()).map_err(|e| e.to_string())?;
    let ips = server::tailscale_ips();
    let local = format!("ws://127.0.0.1:{}/?token={token}", server::PORT);
    let remote: Vec<String> = ips
        .iter()
        .map(|ip| format!("ws://{ip}:{}/?token={token}", server::PORT))
        .collect();
    let main = remote.first().unwrap_or(&local);
    let link = format!("oarlo://pair?url={}", encode(main));
    let code = qrcode::QrCode::new(link.as_bytes()).map_err(|e| e.to_string())?;
    println!(
        "{}",
        code.render::<qrcode::render::unicode::Dense1x2>()
            .quiet_zone(true)
            .build()
    );
    println!("Scan this with the iPhone Camera, or paste one of these into the Oarlo app:");
    for r in &remote {
        println!("  {r}    (Tailscale)");
    }
    println!("  {local}    (this Mac only, e.g. the iOS simulator)");
    if ips.is_empty() {
        println!(
            "No Tailscale address found: to reach this Mac from your phone, install Tailscale on both, sign in, then restart the daemon."
        );
    }
    Ok(())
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

/// The ChatGPT desktop app normally runs its own private app-server; pointed at Codex's
/// managed daemon instead, its threads are the ones the bridge sees. This uses the
/// app's CODEX_APP_SERVER_WS_URL variable, which is not a documented setting.
fn codex_desktop(force: bool) -> Result<(), String> {
    const APP: &str = "/Applications/ChatGPT.app";
    let home = std::env::var("HOME").map_err(|_| "HOME is not set")?;
    if !force && codex_busy(Path::new(&home).join(".codex/sessions").as_path()) {
        return Err("a Codex thread was active in the last 5 minutes; restarting ChatGPT could interrupt it. Re-run with --force when it is done.".into());
    }
    let ok = |c: &mut Command| {
        c.stdout(std::process::Stdio::null())
            .status()
            .is_ok_and(|s| s.success())
    };
    if !ok(Command::new("codex").args(["app-server", "daemon", "start"])) {
        return Err("`codex app-server daemon start` failed; is the Codex CLI installed?".into());
    }
    let running =
        || ok(Command::new("pgrep").args(["-f", &format!("^{APP}/Contents/MacOS/ChatGPT$")]));
    if running() {
        ok(Command::new("osascript").args(["-e", "tell application \"ChatGPT\" to quit"]));
        for _ in 0..40 {
            if !running() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
        if running() {
            return Err("ChatGPT did not quit; quit it yourself and run this again".into());
        }
    }
    let url = format!(
        "CODEX_APP_SERVER_WS_URL=ws+unix://localhost{home}/.codex/app-server-control/app-server-control.sock:/rpc"
    );
    if !ok(Command::new("open").args(["-a", APP, "--env", &url])) {
        return Err("could not open ChatGPT".into());
    }
    println!(
        "ChatGPT is running on the shared Codex app-server. Quitting and reopening it normally undoes this."
    );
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
