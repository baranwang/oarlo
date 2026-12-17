//! One-line JSON requests over the bridge's Unix socket.
use serde_json::Value;
use std::{
    io::{self, BufRead, BufReader, Write},
    os::unix::net::UnixStream,
    path::{Path, PathBuf},
};

/// State folder: `$OARLO_HOME`, else `~/.oarlo`.
pub fn home() -> PathBuf {
    match std::env::var_os("OARLO_HOME") {
        Some(p) => p.into(),
        None => PathBuf::from(std::env::var_os("HOME").expect("HOME is not set")).join(".oarlo"),
    }
}

pub fn socket_path() -> PathBuf {
    home().join("bridge.sock")
}

/// Sends one JSON line and reads one JSON line back. A hook request blocks here
/// until the daemon has an answer, so there is deliberately no read timeout.
pub fn request(sock: &Path, req: &Value) -> io::Result<Value> {
    let mut conn = UnixStream::connect(sock)?;
    writeln!(conn, "{req}")?;
    let mut line = String::new();
    BufReader::new(conn).read_line(&mut line)?;
    serde_json::from_str(&line).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))
}
