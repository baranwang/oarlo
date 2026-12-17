//! `oarlo.scanner`: the back camera's preview, filling the view, reading QR codes. It emits
//! `code` `{ value }` once for each code it sees, `denied` when the user has turned the camera off for
//! the app, and `unavailable` when there is no camera. The session stops with the view.
use std::cell::RefCell;
use std::rc::Rc;

use dispatch2::{DispatchQueue, GlobalQueueIdentifier, DispatchQoS};
use nsh_core::JsonValue;
use nsh_platform_ios::{ComponentContext, Components, NativeComponent};
use objc2::rc::Retained;
use objc2::runtime::{Bool, NSObjectProtocol, ProtocolObject};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_av_foundation::{
    AVCaptureConnection, AVCaptureDevice, AVCaptureDeviceInput, AVCaptureMetadataOutput, AVCaptureMetadataOutputObjectsDelegate, AVCaptureOutput,
    AVCaptureSession, AVCaptureVideoPreviewLayer, AVLayerVideoGravityResizeAspectFill, AVMediaTypeVideo, AVMetadataMachineReadableCodeObject,
    AVMetadataObject, AVMetadataObjectTypeQRCode,
};
use objc2_core_foundation::CGRect;
use objc2_foundation::{NSArray, NSObject};
use objc2_ui_kit::UIView;
use serde_json::json;

define_class!(
    /// A view whose preview layer follows its bounds.
    #[unsafe(super(UIView))]
    #[thread_kind = MainThreadOnly]
    #[name = "OarloScannerView"]
    #[ivars = RefCell<Option<Retained<AVCaptureVideoPreviewLayer>>>]
    struct ScannerView;

    impl ScannerView {
        #[unsafe(method(layoutSubviews))]
        fn layout_subviews(&self) {
            let _: () = unsafe { msg_send![super(self), layoutSubviews] };
            if let Some(layer) = self.ivars().borrow().as_ref() {
                layer.setFrame(self.bounds());
            }
        }
    }
);

struct DelegateIvars {
    context: ComponentContext,
    last: RefCell<String>,
}

define_class!(
    /// Hears the codes the camera reads.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "OarloScannerDelegate"]
    #[ivars = DelegateIvars]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl AVCaptureMetadataOutputObjectsDelegate for Delegate {
        #[unsafe(method(captureOutput:didOutputMetadataObjects:fromConnection:))]
        fn did_output(&self, _output: &AVCaptureOutput, objects: &NSArray<AVMetadataObject>, _connection: &AVCaptureConnection) {
            for object in objects.iter() {
                let Ok(code) = object.downcast::<AVMetadataMachineReadableCodeObject>() else { continue };
                let Some(value) = (unsafe { code.stringValue() }) else { continue };
                let value = value.to_string();
                if *self.ivars().last.borrow() == value {
                    continue;
                }
                *self.ivars().last.borrow_mut() = value.clone();
                self.ivars().context.emit("code", json!({ "value": value }));
            }
        }
    }
);

/// The session, handed to the queue that starts it (AVCaptureSession may be started from any thread).
struct SendSession(Retained<AVCaptureSession>);
unsafe impl Send for SendSession {}

impl SendSession {
    /// Starts or stops the session on a background queue: both block while the camera changes state.
    fn run(self, start: bool) {
        DispatchQueue::global_queue(GlobalQueueIdentifier::QualityOfService(DispatchQoS::UserInitiated)).exec_async(move || {
            let s = self;
            unsafe {
                if start {
                    s.0.startRunning()
                } else {
                    s.0.stopRunning()
                }
            }
        });
    }
}

struct Scanner {
    view: Retained<ScannerView>,
    session: Retained<AVCaptureSession>,
    _delegate: Retained<Delegate>,
}

impl NativeComponent for Scanner {
    fn view(&self) -> &UIView {
        &self.view
    }

    fn set_prop(&mut self, _name: &str, _value: Option<&JsonValue>) {}
}

impl Drop for Scanner {
    fn drop(&mut self) {
        SendSession(self.session.clone()).run(false);
    }
}

fn make(context: ComponentContext) -> Box<dyn NativeComponent> {
    let mtm = MainThreadMarker::new().expect("main thread");
    let view: Retained<ScannerView> = {
        let this = ScannerView::alloc(mtm).set_ivars(RefCell::new(None));
        unsafe { msg_send![super(this), initWithFrame: CGRect::default()] }
    };
    let delegate: Retained<Delegate> = {
        let this = Delegate::alloc(mtm).set_ivars(DelegateIvars { context: context.clone(), last: RefCell::new(String::new()) });
        unsafe { msg_send![super(this), init] }
    };
    let session = unsafe { AVCaptureSession::new() };
    let media = unsafe { AVMediaTypeVideo }.expect("AVMediaTypeVideo");
    let camera = unsafe { AVCaptureDevice::defaultDeviceWithMediaType(media) };
    let input = camera.and_then(|c| unsafe { AVCaptureDeviceInput::deviceInputWithDevice_error(&c) }.ok());
    let Some(input) = input else {
        context.emit("unavailable", JsonValue::Null);
        return Box::new(Scanner { view, session, _delegate: delegate });
    };
    unsafe {
        if session.canAddInput(&input) {
            session.addInput(&input);
        }
        let output = AVCaptureMetadataOutput::new();
        session.addOutput(&output);
        output.setMetadataObjectsDelegate_queue(Some(ProtocolObject::from_ref(&*delegate)), Some(DispatchQueue::main()));
        output.setMetadataObjectTypes(Some(&NSArray::from_slice(&[AVMetadataObjectTypeQRCode])));
        let layer = AVCaptureVideoPreviewLayer::layerWithSession(&session);
        layer.setVideoGravity(AVLayerVideoGravityResizeAspectFill.expect("AVLayerVideoGravityResizeAspectFill"));
        view.layer().addSublayer(&layer);
        *view.ivars().borrow_mut() = Some(layer);
    }
    // Asks for the camera the first time (the system's prompt), then starts off the main thread.
    let s = SendSession(session.clone());
    let ctx = context.clone();
    let granted = block2::RcBlock::new(move |ok: Bool| {
        if ok.as_bool() {
            SendSession(s.0.clone()).run(true);
        } else {
            ctx.emit("denied", JsonValue::Null);
        }
    });
    unsafe { AVCaptureDevice::requestAccessForMediaType_completionHandler(media, &granted) };
    Box::new(Scanner { view, session, _delegate: delegate })
}

pub fn register(components: &Components) {
    components.register("oarlo.scanner", Rc::new(make));
}
