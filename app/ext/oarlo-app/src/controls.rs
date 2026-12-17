//! `oarlo.button`: UIKit's button in the app's kinds, on iOS 26's glass (`kind`: `primary`, prominent
//! glass in `tint` with `tint_text` on it, the app's brand; `bordered`, glass; `plain`; `danger`, glass in red), `size` `large` or
//! `small`, `disabled`, `loading` (the system's activity indicator). Before iOS 26: filled and gray.
//! It reports its own size and emits `press`.
use std::rc::Rc;

use nsh_core::JsonValue;
use nsh_platform_ios::{ComponentContext, Components, NativeComponent};
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObjectProtocol};
use objc2::{ClassType, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_foundation::{NSObject, NSString};
use objc2_ui_kit::{UIButton, UIButtonConfiguration, UIButtonConfigurationSize, UIColor, UIControlEvents, UIView};

define_class!(
    /// The target of the button's action: emits `press` to the app.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "OarloButtonTarget"]
    #[ivars = ComponentContext]
    struct Target;

    unsafe impl NSObjectProtocol for Target {}

    impl Target {
        #[unsafe(method(pressed:))]
        fn pressed(&self, _sender: &UIButton) {
            self.ivars().emit("press", JsonValue::Null);
        }
    }
);

struct Button {
    button: Retained<UIButton>,
    _target: Retained<Target>,
    context: ComponentContext,
    mtm: MainThreadMarker,
    title: String,
    kind: String,
    large: bool,
    loading: bool,
    tint: Option<Retained<UIColor>>,
    tint_text: Option<Retained<UIColor>>,
}

/// `#rrggbb` or `#rrggbbaa`, as the app's tokens give colors.
fn color(hex: &str) -> Option<Retained<UIColor>> {
    let h = hex.strip_prefix('#')?;
    let v = |i: usize| u8::from_str_radix(h.get(i..i + 2)?, 16).ok().map(|b| f64::from(b) / 255.0);
    let a = if h.len() >= 8 { v(6)? } else { 1.0 };
    Some(UIColor::colorWithRed_green_blue_alpha(v(0)?, v(2)?, v(4)?, a))
}

/// iOS 26's glass configurations, when this system has them.
fn has_glass() -> bool {
    UIButtonConfiguration::class().responds_to(sel!(glassButtonConfiguration))
}

impl Button {
    fn configure(&self) {
        let mtm = self.mtm;
        let glass = has_glass();
        let config = match (self.kind.as_str(), glass) {
            ("primary", true) => UIButtonConfiguration::prominentGlassButtonConfiguration(mtm),
            ("primary", false) => UIButtonConfiguration::filledButtonConfiguration(mtm),
            ("plain", _) => UIButtonConfiguration::plainButtonConfiguration(mtm),
            (_, true) => UIButtonConfiguration::glassButtonConfiguration(mtm),
            (_, false) => UIButtonConfiguration::grayButtonConfiguration(mtm),
        };
        config.setTitle(Some(&NSString::from_str(&self.title)));
        config.setButtonSize(if self.large { UIButtonConfigurationSize::Large } else { UIButtonConfigurationSize::Medium });
        config.setShowsActivityIndicator(self.loading);
        // The app's ink: the label color, for the prominent button's fill and the others' text.
        let label = UIColor::labelColor();
        match self.kind.as_str() {
            "primary" => {
                config.setBaseBackgroundColor(Some(self.tint.as_deref().unwrap_or(&label)));
                config.setBaseForegroundColor(Some(self.tint_text.as_deref().unwrap_or(&UIColor::systemBackgroundColor())));
            }
            "danger" => config.setBaseForegroundColor(Some(&UIColor::systemRedColor())),
            _ => config.setBaseForegroundColor(Some(&label)),
        }
        self.button.setConfiguration(Some(&config));
        let s = self.button.intrinsicContentSize();
        self.context.set_size(s.width.ceil() as f32, s.height.ceil() as f32);
    }
}

impl NativeComponent for Button {
    fn view(&self) -> &UIView {
        &self.button
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        let text = || value.and_then(JsonValue::as_str).unwrap_or("").to_string();
        let on = || value.and_then(JsonValue::as_bool).unwrap_or(false);
        match name {
            "title" => self.title = text(),
            "kind" => self.kind = text(),
            "size" => self.large = text() == "large",
            "loading" => self.loading = on(),
            "tint" => self.tint = color(&text()),
            "tintText" => self.tint_text = color(&text()),
            "disabled" => {
                self.button.setEnabled(!on());
                return;
            }
            _ => return,
        }
        self.configure();
    }
}

fn make(context: ComponentContext) -> Box<dyn NativeComponent> {
    let mtm = MainThreadMarker::new().expect("main thread");
    let target: Retained<Target> = {
        let this = Target::alloc(mtm).set_ivars(context.clone());
        unsafe { msg_send![super(this), init] }
    };
    let button = UIButton::buttonWithConfiguration_primaryAction(&UIButtonConfiguration::plainButtonConfiguration(mtm), None);
    unsafe { button.addTarget_action_forControlEvents(Some(&target as &AnyObject), sel!(pressed:), UIControlEvents::PrimaryActionTriggered) };
    let b = Button { button, _target: target, context, mtm, title: String::new(), kind: "bordered".into(), large: false, loading: false, tint: None, tint_text: None };
    b.configure();
    Box::new(b)
}

pub fn register(components: &Components) {
    components.register("oarlo.button", Rc::new(make));
}
