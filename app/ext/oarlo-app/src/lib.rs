//! The phone app's Rust on iOS: an in-app QR scanner for pairing links (src/scanner.rs) and the
//! system's buttons (src/controls.rs).
use nsh_core::prelude::*;

/// The in-app QR scanner's module: whether this host has it.
#[module]
pub struct Scanner;

#[module]
impl Scanner {
    /// Whether this host has the in-app scanner (`oarlo.scanner`): iOS.
    pub fn available() -> bool {
        cfg!(target_os = "ios")
    }

    /// Whether this host draws the system's buttons (`oarlo.button`): iOS.
    pub fn native_controls() -> bool {
        cfg!(target_os = "ios")
    }
}

#[native_module("oarlo-app")]
fn native(registry: &mut Registry) {
    registry.module::<Scanner>();
}

#[cfg(target_os = "ios")]
mod controls;
#[cfg(target_os = "ios")]
mod scanner;

/// The camera's QR scanner (`oarlo.scanner`) and the system's buttons (`oarlo.button`).
#[native_components(ios)]
fn components(components: &nsh_platform_ios::Components) {
    scanner::register(components);
    controls::register(components);
}
