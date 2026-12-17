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

/// The phone itself.
#[module]
pub struct Device;

#[module]
impl Device {
    /// The name the system gives this phone, for the hosts' lists: UIKit's on iOS ("iPhone" since
    /// iOS 16, unless the app holds Apple's user-assigned-device-name entitlement), the model on
    /// Android ("Pixel 9"); "" elsewhere.
    pub async fn name() -> String {
        #[cfg(target_os = "ios")]
        {
            run_on_main_thread(|| {
                let mtm = objc2::MainThreadMarker::new().expect("main thread");
                objc2_ui_kit::UIDevice::currentDevice(mtm).name().to_string()
            })
            .await
            .unwrap_or_default()
        }
        #[cfg(target_os = "android")]
        {
            let mut value = [0 as std::ffi::c_char; 92];
            // SAFETY: `value` has PROP_VALUE_MAX (92) bytes; the value comes back NUL-terminated.
            unsafe {
                libc::__system_property_get(c"ro.product.model".as_ptr(), value.as_mut_ptr());
                std::ffi::CStr::from_ptr(value.as_ptr()).to_string_lossy().into_owned()
            }
        }
        #[cfg(not(any(target_os = "ios", target_os = "android")))]
        String::new()
    }
}

#[native_module("oarlo-app")]
fn native(registry: &mut Registry) {
    registry.module::<Scanner>();
    registry.module::<Device>();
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
