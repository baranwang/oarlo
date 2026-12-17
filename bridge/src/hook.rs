//! The Claude Code hook command: forwards the hook's JSON to the daemon.
use crate::ipc;
use serde_json::{Value, json};
use std::{
    io::{self, Read},
    path::Path,
};

/// Sends a hook event to the daemon. For a PermissionRequest this blocks until the
/// phone answers (or the desktop does first); the result is the hook output to print.
/// `inbox` and `token`: the session's messaging socket and the token it asks for.
pub fn forward(
    sock: &Path,
    event: &Value,
    inbox: Option<&str>,
    token: Option<&str>,
) -> io::Result<Option<Value>> {
    let req = json!({"op": "hook", "inbox": inbox, "inbox_token": token, "event": event});
    let reply = ipc::request(sock, &req)?;
    Ok(reply.get("output").cloned())
}

/// `oarlo hook`. Must never fail or print noise: with no daemon running Claude
/// has to behave exactly as if the hook were not installed.
pub fn run() {
    let mut input = String::new();
    if io::stdin().read_to_string(&mut input).is_err() {
        return;
    }
    let Ok(event) = serde_json::from_str::<Value>(&input) else {
        return;
    };
    let inbox = std::env::var("CLAUDE_CODE_MESSAGING_SOCKET").ok();
    let token = std::env::var("CLAUDE_CODE_MESSAGING_TOKEN").ok();
    if let Ok(Some(out)) = forward(
        &ipc::socket_path(),
        &event,
        inbox.as_deref(),
        token.as_deref(),
    ) {
        println!("{out}");
    }
}
