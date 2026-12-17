//! Oarlo bridge: connects the AI agents running on this computer to the phone app.
//! A daemon (`daemon`) keeps the sessions of Claude Code (its hooks, `hook`, and
//! formats, `claude`) and Codex (its app-server, `codex`), serves paired devices over a
//! WebSocket (`server`, `host`) and local tools over a local socket (`ipc`).
pub mod activity;
pub mod claude;
pub mod codex;
pub mod daemon;
pub mod hook;
pub mod host;
pub mod ipc;
pub mod server;
pub mod setup;
pub mod tunnel;
pub mod ws;
