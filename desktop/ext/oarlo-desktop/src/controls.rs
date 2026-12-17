//! The system's own controls on macOS, for the TSX app's `nativeComponent`s (src/ui.tsx):
//! `oarlo.switch` (NSSwitch), `oarlo.popup` (NSPopUpButton) and `oarlo.button` (a push
//! NSButton). Each reports its size, takes its props as JSON and emits what the user did.
use nsh_core::JsonValue;
use nsh_platform_macos::{ComponentContext, Components, NativeComponent};
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, Message, define_class, msg_send, sel};
use objc2_app_kit::{
    NSButton, NSColor, NSControl, NSControlSize, NSControlStateValueOff, NSControlStateValueOn,
    NSPopUpButton, NSSwitch, NSView,
};
use objc2_foundation::{NSArray, NSPoint, NSRect, NSSize, NSString};
use serde_json::json;
use std::cell::RefCell;
use std::rc::Rc;

/// What a control's action reports: its kind, and the popup's values by item.
struct Ivars {
    context: ComponentContext,
    values: RefCell<Vec<String>>,
}

define_class!(
    /// The target of a control's action: emits `change` or `press` to the app.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "OarloControlTarget"]
    #[ivars = Ivars]
    struct Target;

    impl Target {
        #[unsafe(method(switched:))]
        fn switched(&self, sender: &NSSwitch) {
            self.ivars().context.emit("change", json!({ "on": sender.state() == NSControlStateValueOn }));
        }

        #[unsafe(method(picked:))]
        fn picked(&self, sender: &NSPopUpButton) {
            let i = sender.indexOfSelectedItem();
            if let Some(v) = usize::try_from(i).ok().and_then(|i| self.ivars().values.borrow().get(i).cloned()) {
                self.ivars().context.emit("change", json!({ "value": v }));
            }
        }

        #[unsafe(method(pressed:))]
        fn pressed(&self, _sender: &NSButton) {
            self.ivars().context.emit("press", JsonValue::Null);
        }
    }
);

impl Target {
    fn new(context: ComponentContext, mtm: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(Ivars {
            context,
            values: RefCell::new(vec![]),
        });
        unsafe { msg_send![super(this), init] }
    }
}

fn wire(control: &NSControl, target: &Target, action: objc2::runtime::Sel) {
    unsafe {
        control.setTarget(Some(target as &AnyObject));
        control.setAction(Some(action));
    }
}

/// Tells NSH the control's own size, so the container takes it.
fn fit(view: &NSView, context: &ComponentContext) {
    let s = view.fittingSize();
    context.set_size(s.width.ceil() as f32, s.height.ceil() as f32);
}

fn as_view<T: Message + AsRef<NSView>>(v: &Retained<T>) -> Retained<NSView> {
    let view: &NSView = (**v).as_ref();
    view.retain()
}

struct Switch {
    switch: Retained<NSSwitch>,
    _target: Retained<Target>,
}

impl NativeComponent for Switch {
    fn view(&self) -> Retained<NSView> {
        as_view(&self.switch)
    }
    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        match name {
            "on" => self
                .switch
                .setState(if value.and_then(JsonValue::as_bool).unwrap_or(false) {
                    NSControlStateValueOn
                } else {
                    NSControlStateValueOff
                }),
            "disabled" => self
                .switch
                .setEnabled(!value.and_then(JsonValue::as_bool).unwrap_or(false)),
            _ => {}
        }
    }
}

struct Popup {
    popup: Retained<NSPopUpButton>,
    target: Retained<Target>,
    context: ComponentContext,
    value: Option<String>,
}

impl Popup {
    fn select(&self) {
        let values = self.target.ivars().values.borrow();
        if let Some(i) = self
            .value
            .as_ref()
            .and_then(|v| values.iter().position(|x| x == v))
        {
            self.popup.selectItemAtIndex(i as isize);
        }
    }
}

impl NativeComponent for Popup {
    fn view(&self) -> Retained<NSView> {
        as_view(&self.popup)
    }
    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        match name {
            // [{ value, title }]
            "items" => {
                let items = value
                    .and_then(JsonValue::as_array)
                    .cloned()
                    .unwrap_or_default();
                let titles: Vec<Retained<NSString>> = items
                    .iter()
                    .map(|i| NSString::from_str(i["title"].as_str().unwrap_or("")))
                    .collect();
                *self.target.ivars().values.borrow_mut() = items
                    .iter()
                    .map(|i| i["value"].as_str().unwrap_or("").to_string())
                    .collect();
                self.popup.removeAllItems();
                self.popup
                    .addItemsWithTitles(&NSArray::from_retained_slice(&titles));
                self.select();
                fit(&self.popup, &self.context);
            }
            "value" => {
                self.value = value.and_then(JsonValue::as_str).map(str::to_string);
                self.select();
            }
            "disabled" => self
                .popup
                .setEnabled(!value.and_then(JsonValue::as_bool).unwrap_or(false)),
            _ => {}
        }
    }
}

struct Button {
    button: Retained<NSButton>,
    _target: Retained<Target>,
    context: ComponentContext,
}

impl NativeComponent for Button {
    fn view(&self) -> Retained<NSView> {
        as_view(&self.button)
    }
    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        let text = || value.and_then(JsonValue::as_str).unwrap_or("");
        match name {
            "title" => {
                self.button.setTitle(&NSString::from_str(text()));
                fit(&self.button, &self.context);
            }
            // "bordered" | "prominent" (the default button: the accent, Return) | "destructive"
            "kind" => {
                self.button
                    .setKeyEquivalent(&NSString::from_str(if text() == "prominent" {
                        "\r"
                    } else {
                        ""
                    }));
                self.button.setHasDestructiveAction(text() == "destructive");
                let red = NSColor::systemRedColor();
                self.button
                    .setContentTintColor((text() == "destructive").then_some(&*red));
            }
            "disabled" => self
                .button
                .setEnabled(!value.and_then(JsonValue::as_bool).unwrap_or(false)),
            _ => {}
        }
    }
}

pub fn register(components: &Components) {
    components.register(
        "oarlo.switch",
        Rc::new(|context: ComponentContext| -> Box<dyn NativeComponent> {
            let mtm = MainThreadMarker::new().expect("main thread");
            let switch = NSSwitch::initWithFrame(
                NSSwitch::alloc(mtm),
                NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(32.0, 18.0)),
            );
            switch.setControlSize(NSControlSize::Small);
            let target = Target::new(context.clone(), mtm);
            wire(&switch, &target, sel!(switched:));
            fit(&switch, &context);
            Box::new(Switch {
                switch,
                _target: target,
            })
        }),
    );
    components.register(
        "oarlo.popup",
        Rc::new(|context: ComponentContext| -> Box<dyn NativeComponent> {
            let mtm = MainThreadMarker::new().expect("main thread");
            let popup = NSPopUpButton::initWithFrame_pullsDown(
                NSPopUpButton::alloc(mtm),
                NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(100.0, 24.0)),
                false,
            );
            let target = Target::new(context.clone(), mtm);
            wire(&popup, &target, sel!(picked:));
            Box::new(Popup {
                popup,
                target,
                context,
                value: None,
            })
        }),
    );
    components.register(
        "oarlo.button",
        Rc::new(|context: ComponentContext| -> Box<dyn NativeComponent> {
            let mtm = MainThreadMarker::new().expect("main thread");
            let target = Target::new(context.clone(), mtm);
            let button = unsafe {
                NSButton::buttonWithTitle_target_action(
                    &NSString::new(),
                    Some(&target as &AnyObject),
                    Some(sel!(pressed:)),
                    mtm,
                )
            };
            Box::new(Button {
                button,
                _target: target,
                context,
            })
        }),
    );
}
