//! Local sockets and the little else that differs between macOS/Linux and Windows.
//! The bridge's control socket is a Unix socket on every system (Windows 10 1803+ has
//! AF_UNIX); Claude's session inbox is one too, except on Windows, where it is a named pipe.
use serde_json::Value;
use std::{
    fs,
    io::{self, BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::Command,
};

#[cfg(unix)]
pub use std::os::unix::net::{UnixListener as Listener, UnixStream as Stream};
#[cfg(windows)]
pub use uds_windows::{UnixListener as Listener, UnixStream as Stream};

/// State folder: `$OARLO_HOME`, else `~/.oarlo`.
pub fn home() -> PathBuf {
    match std::env::var_os("OARLO_HOME") {
        Some(p) => p.into(),
        None => std::env::home_dir().expect("no home folder").join(".oarlo"),
    }
}

pub fn socket_path() -> PathBuf {
    home().join("bridge.sock")
}

pub fn connect(sock: &Path) -> io::Result<Stream> {
    Stream::connect(sock)
}

/// Listens at `sock`, which only this user can reach: the folder is 700 and the socket
/// 600 on Unix; on Windows both sit in the user's profile, which only they can open.
/// Errors if a live listener is already there; a dead one's socket file is replaced.
pub fn listen(sock: &Path) -> io::Result<Listener> {
    let dir = sock.parent().unwrap_or(Path::new("."));
    let mut b = fs::DirBuilder::new();
    b.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut b, 0o700);
    b.create(dir)?;
    // Not `exists()`: on Windows that follows the socket's reparse point and says no.
    if fs::symlink_metadata(sock).is_ok() {
        if connect(sock).is_ok() {
            return Err(io::Error::new(
                io::ErrorKind::AddrInUse,
                "a bridge daemon is already running",
            ));
        }
        fs::remove_file(sock)?;
    }
    let listener = Listener::bind(sock)?;
    #[cfg(unix)]
    fs::set_permissions(sock, std::os::unix::fs::PermissionsExt::from_mode(0o600))?;
    Ok(listener)
}

/// Opens a Claude session's inbox (`CLAUDE_CODE_MESSAGING_SOCKET`) for writing.
pub fn connect_inbox(path: &str) -> io::Result<Box<dyn Write>> {
    #[cfg(windows)]
    if path.starts_with(r"\\.\pipe\") {
        return Ok(Box::new(fs::OpenOptions::new().write(true).open(path)?));
    }
    Ok(Box::new(Stream::connect(path)?))
}

/// Whether a Claude session's inbox still has a listener.
pub fn inbox_live(path: &str) -> bool {
    match connect_inbox(path) {
        Ok(_) => true,
        // ERROR_PIPE_BUSY: every instance of the pipe is taken, so its server is alive.
        Err(e) => cfg!(windows) && e.raw_os_error() == Some(231),
    }
}

/// Options for a file only this user can read: mode 600 on Unix; on Windows the
/// profile's own permissions do it.
pub fn private_file() -> fs::OpenOptions {
    #[allow(unused_mut)]
    let mut o = fs::OpenOptions::new();
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    o
}

/// A command for a background program: on Windows, without a console window flashing
/// up from the desktop app.
pub fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(program);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000); // CREATE_NO_WINDOW
    c
}

/// Sends one JSON line and reads one JSON line back. A hook request blocks here
/// until the daemon has an answer, so there is deliberately no read timeout.
pub fn request(sock: &Path, req: &Value) -> io::Result<Value> {
    let mut conn = connect(sock)?;
    writeln!(conn, "{req}")?;
    let mut line = String::new();
    BufReader::new(conn).read_line(&mut line)?;
    serde_json::from_str(&line).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))
}
