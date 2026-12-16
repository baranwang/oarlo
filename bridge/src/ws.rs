//! A blocking WebSocket loop that both reads and writes on one thread: the stream has
//! a short read timeout, and queued outgoing messages are sent between reads.
use serde_json::Value;
use std::{
    io::{ErrorKind, Read, Write},
    sync::mpsc::Receiver,
    time::Duration,
};
use tungstenite::{Error, Message, WebSocket};

/// How long a read waits before queued messages get their turn.
pub const POLL: Duration = Duration::from_millis(50);

/// Runs until the peer closes. `on_text` gets every text frame; `out` is sent as JSON.
/// The stream must already have a read timeout (`POLL`).
pub fn pump<S: Read + Write>(
    ws: &mut WebSocket<S>,
    out: &Receiver<Value>,
    mut on_text: impl FnMut(&str),
) -> Result<(), Error> {
    loop {
        while let Ok(v) = out.try_recv() {
            ws.send(Message::text(v.to_string()))?;
            // A message marked `"close": true` is the last: the connection ends after it.
            if v["close"] == true {
                let _ = ws.close(None);
                let _ = ws.flush();
                return Ok(());
            }
        }
        match ws.read() {
            Ok(Message::Text(t)) => on_text(t.as_str()),
            Ok(Message::Close(_)) | Err(Error::ConnectionClosed | Error::AlreadyClosed) => {
                return Ok(());
            }
            Ok(_) => {}
            Err(Error::Io(e))
                if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) =>
            {
                // Pongs to the peer's pings are queued by tungstenite until a flush.
                match ws.flush() {
                    Ok(()) => {}
                    Err(Error::Io(e)) if e.kind() == ErrorKind::WouldBlock => {}
                    Err(e) => return Err(e),
                }
            }
            Err(e) => return Err(e),
        }
    }
}
