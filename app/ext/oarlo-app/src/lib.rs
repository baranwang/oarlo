//! The phone app's Rust: an in-app QR scanner for pairing links on iOS (src/scanner.rs).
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
}

#[native_module("oarlo-app")]
fn native(registry: &mut Registry) {
    registry.module::<Scanner>();
}

#[cfg(target_os = "ios")]
mod scanner;

/// The camera's QR scanner (`oarlo.scanner`).
#[native_components(ios)]
fn components(components: &nsh_platform_ios::Components) {
    scanner::register(components);
}
