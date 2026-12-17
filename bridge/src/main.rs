use oarlo::{daemon, hook, ipc, setup};
use serde_json::{Map, Value, json};
use std::{
    io::{BufRead, BufReader, Write},
    process::exit,
};

const USAGE: &str = "usage: oarlo <command>
  daemon                           run the bridge daemon (Claude, Codex and the phone server)
  pair                             show a QR code, link and pairing code for a new device
  devices                          list the paired devices
  revoke <device>                  stop a device from connecting (id prefix is enough)
  reset-credentials                revoke every device: all of them must pair again
  route add <url> [--public]       add a route: a private-network ws:// address, or a
                                   tunnel or public wss:// address
  route rm <url>                   remove a route added by hand
  route off|on <url>               stop or start telling devices about a route
  routes                           list the routes, in trying order, with their state
  tunnel setup                     create a Cloudflare Tunnel from your account (opens the
                                   browser to make an API token, then asks for it)
  tunnel add --token <t> [--url <https://host>] | --url <https://host>
                                   use a tunnel you already have: with its token Oarlo
                                   runs cloudflared; with only the address you run it
  tunnel rm | tunnel check         forget the tunnel / check that it answers
  service on|off                   let devices connect, or refuse and disconnect them
  port <number>                    move the device server to another port
  activity [--device D]            what devices did here in the last 30 days
  codex-desktop [--force]          relaunch the ChatGPT desktop app on the shared Codex
                                   app-server, so the bridge sees its threads (unofficial)
  install [--config-dir D] [--from S]
                                   link this binary into ~/.oarlo/bin and install the Oarlo
                                   plugin into Claude Code (D: a CLAUDE_CONFIG_DIR such as the
                                   desktop app's; S: marketplace source, default this checkout
                                   or baranwang/oarlo)
  uninstall [--config-dir D]       remove the plugin and the link
  hook                             Claude Code hook command (reads the hook JSON on stdin)
  status                           bridge status: devices connected, Codex, sessions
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
        eprintln!("oarlo: {e}");
        exit(1);
    }
}

fn run(args: &[String]) -> Result<(), String> {
    let arg = |i: usize| args.get(i).map(String::as_str);
    match arg(0) {
        Some("daemon") => daemon::serve(&ipc::socket_path(), daemon::Options::from_env())
            .map_err(|e| e.to_string()),
        Some("pair") => pair(),
        Some("devices") => call(json!({"op": "devices"})),
        Some("revoke") => {
            call(json!({"op": "revoke", "device": arg(1).ok_or("revoke needs a device id")?}))
        }
        Some("reset-credentials") => call(json!({"op": "reset_credentials"})),
        Some("routes") => call(json!({"op": "routes"})),
        Some("activity") => call(json!({"op": "activity", "device": flag(args, "--device")?})),
        Some("service") => match arg(1) {
            Some(v @ ("on" | "off")) => call(json!({"op": "service_set", "on": v == "on"})),
            _ => Err("usage: oarlo service on|off".into()),
        },
        Some("port") => {
            let port: u64 = arg(1)
                .and_then(|p| p.parse().ok())
                .ok_or("usage: oarlo port <number>")?;
            call(json!({"op": "port_set", "port": port}))
        }
        Some("tunnel") => match arg(1) {
            Some("setup") => tunnel_setup(),
            Some("add") => {
                let url = flag(args, "--url")?;
                let token = flag(args, "--token")?;
                let url = match (url, token) {
                    (Some(u), _) => u.to_string(),
                    (None, Some(t)) => ask(&format!(
                        "The tunnel's address (https://…) for token {}…: ",
                        &t[..t.len().min(6)]
                    ))?,
                    (None, None) => {
                        return Err(
                            "usage: oarlo tunnel add --token <t> [--url <https://host>]".into()
                        );
                    }
                };
                call(json!({"op": "tunnel_add", "url": url, "token": token}))
            }
            Some("rm") => call(json!({"op": "tunnel_remove"})),
            Some("check") => call(json!({"op": "tunnel_check", "wait": 10})),
            _ => Err("usage: oarlo tunnel setup | add | rm | check".into()),
        },
        Some("route") => match (arg(1), arg(2)) {
            (Some(v @ ("off" | "on")), Some(url)) => {
                call(json!({"op": "route_set", "url": url, "off": v == "off"}))
            }
            (Some("add"), Some(url)) => {
                call(json!({"op": "route_add", "url": url, "public": arg(3) == Some("--public")}))
            }
            (Some("rm"), Some(url)) => call(json!({"op": "route_remove", "url": url})),
            _ => Err("usage: oarlo route add <wss://url> [--public] | oarlo route rm <url>".into()),
        },
        Some("codex-desktop") => codex_desktop(arg(1) == Some("--force")),
        Some("hook") => {
            hook::run();
            Ok(())
        }
        Some("install") => install(&args[1..]),
        Some("uninstall") => uninstall(&args[1..]),
        Some("sessions") => call(json!({"op": "sessions"})),
        Some("pending") => call(json!({"op": "pending"})),
        Some("status") => call(json!({"op": "status"})),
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
    format!("cannot reach the daemon ({e}); start it with `oarlo daemon`")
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
    let mut conn = ipc::connect(&ipc::socket_path()).map_err(daemon_error)?;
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

fn install(args: &[String]) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    setup::install(flag(args, "--config-dir")?, flag(args, "--from")?, &exe)?;
    println!(
        "Installed the Oarlo plugin; hooks run {}.",
        setup::bin_link()?.display()
    );
    println!(
        "Start `oarlo daemon`, then open a new Claude session: running sessions load the plugin on their next start."
    );
    Ok(())
}

fn uninstall(args: &[String]) -> Result<(), String> {
    setup::uninstall(flag(args, "--config-dir")?)?;
    println!(
        "Removed the Oarlo plugin and {}.",
        setup::bin_link()?.display()
    );
    Ok(())
}

fn pair() -> Result<(), String> {
    let r = ipc::request(&ipc::socket_path(), &json!({"op": "pair_code"})).map_err(daemon_error)?;
    if let Some(e) = r["error"].as_str() {
        return Err(e.into());
    }
    let link = r["link"].as_str().unwrap_or("");
    println!("{}", setup::qr_text(link)?);
    println!("Scan this with the phone's camera, or in the Oarlo app paste the link:\n  {link}\n");
    println!(
        "Or enter an address and the pairing code {}:",
        r["code"].as_str().unwrap_or("")
    );
    let routes = r["host"]["routes"].as_array().cloned().unwrap_or_default();
    for route in &routes {
        let label = route["label"]
            .as_str()
            .unwrap_or(match route["type"].as_str() {
                Some("lan") => "Local network",
                Some("private") => "Private network",
                Some("tunnel") => "Tunnel",
                _ => "Public address",
            });
        println!("  {}    ({label})", route["url"].as_str().unwrap_or(""));
    }
    if routes.is_empty() {
        println!("  (no route: this host has no local or private-network address)");
    }
    println!(
        "The code is valid for {} minutes and works once.",
        r["expires_in"].as_u64().unwrap_or(600).div_ceil(60)
    );
    Ok(())
}

fn ask(prompt: &str) -> Result<String, String> {
    print!("{prompt}");
    std::io::stdout().flush().map_err(|e| e.to_string())?;
    let mut line = String::new();
    std::io::stdin()
        .read_line(&mut line)
        .map_err(|e| e.to_string())?;
    Ok(line.trim().to_string())
}

fn local(req: Value) -> Result<Value, String> {
    let r = ipc::request(&ipc::socket_path(), &req).map_err(daemon_error)?;
    match r["error"].as_str() {
        Some(e) => Err(e.into()),
        None => Ok(r),
    }
}

/// `oarlo tunnel setup`: an API token from the template link, a domain, a subdomain; then
/// the daemon creates the tunnel, its DNS record, and runs cloudflared.
fn tunnel_setup() -> Result<(), String> {
    if oarlo::tunnel::cloudflared().is_none() {
        return Err("cloudflared is not installed: `brew install cloudflared` (or see Cloudflare's docs), then run this again".into());
    }
    println!(
        "Create an API token for Oarlo in your browser (Cloudflare Tunnel: Edit, DNS: Edit, Zone: Read are filled in):"
    );
    println!("  {}", oarlo::tunnel::TOKEN_LINK);
    let _ = std::process::Command::new(if cfg!(windows) { "explorer" } else { "open" })
        .arg(oarlo::tunnel::TOKEN_LINK)
        .status();
    let token = ask("Paste the token here: ")?;
    let zones = local(json!({"op": "tunnel_zones", "api_token": token}))?["zones"].clone();
    let list = zones.as_array().cloned().unwrap_or_default();
    if list.is_empty() {
        return Err("this Cloudflare account has no domains yet. A tunnel needs a domain on Cloudflare; without one, Tailscale also lets you reach this host from anywhere".into());
    }
    for (i, z) in list.iter().enumerate() {
        println!("  {}. {}", i + 1, z["name"].as_str().unwrap_or(""));
    }
    let pick: usize = if list.len() == 1 {
        1
    } else {
        ask("Domain number: ")?
            .parse()
            .map_err(|_| "not a number")?
    };
    let z = list.get(pick.wrapping_sub(1)).ok_or("no such domain")?;
    let sub = ask("Subdomain [oarlo]: ")?;
    let sub = if sub.is_empty() {
        "oarlo".to_string()
    } else {
        sub
    };
    let base = json!({"op": "tunnel_setup", "api_token": token, "zone": z["id"], "zone_name": z["name"], "account": z["account"], "subdomain": sub});
    for (step, what) in [
        ("create", "Create the tunnel"),
        ("dns", "Add the DNS record"),
        ("start", "Start cloudflared"),
    ] {
        let mut req = base.clone();
        req["step"] = step.into();
        local(req)?;
        println!("✓ {what}");
    }
    let up = local(json!({"op": "tunnel_check", "wait": 30}))?["ok"] == true;
    println!(
        "{}",
        if up {
            "The tunnel is connected. Paired devices get the new route automatically."
        } else {
            "The tunnel isn't answering yet: `oarlo tunnel check` again in a minute."
        }
    );
    Ok(())
}

fn codex_desktop(force: bool) -> Result<(), String> {
    setup::codex_desktop(force)?;
    println!(
        "ChatGPT is running on the shared Codex app-server. Quitting and reopening it normally undoes this."
    );
    Ok(())
}
