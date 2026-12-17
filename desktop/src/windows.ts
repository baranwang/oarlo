// The app's windows: the menu-bar popover, the settings window and the pairing panel.
// A menu bar app (nsh.json `macos.activationPolicy`), in the Dock while the settings window is
// open; the app keeps running with none open.
import { signal } from "nsh";
import type { Bounds, Point, Size } from "nsh";
import { displays, Window } from "nsh/desktop";
import { steps } from "./ui";
import { Bridge } from "oarlo-desktop";

export type PageName = "overview" | "devices" | "routes" | "agents" | "activity" | "general";
export const page = signal<PageName>("overview");

const POPOVER: Size = { width: steps(80), height: steps(105) };

/** Below the icon, on its display, kept inside the visible area. */
function atIcon(b: Bounds): Point {
  const d = displays().find((d) => b.origin.x >= d.bounds.origin.x && b.origin.x < d.bounds.origin.x + d.bounds.size.width) ?? displays()[0];
  if (!d) return { x: b.origin.x, y: b.origin.y + b.size.height };
  const a = d.visibleBounds;
  const x = Math.min(Math.max(b.origin.x + (b.size.width - POPOVER.width) / 2, a.origin.x + steps(2)), a.origin.x + a.size.width - POPOVER.width - steps(2));
  return { x, y: b.origin.y + b.size.height + steps(1) };
}

// The components are set by App.tsx (it imports every window, so this module doesn't).
export const views: { popover?: () => any; settings?: () => any; pairing?: () => any } = {};

export function openPopover(bounds: Bounds | null) {
  const open = Window.get("popover");
  if (open) return open.close();
  Window.open(views.popover!, {
    id: "popover",
    kind: "popup",
    title: "Oarlo",
    defaultSize: POPOVER,
    sizeToContent: "height",
    closeOnBlur: true,
    closeOnEscape: true,
    transparent: true,
    shadow: true,
    ...(bounds ? { defaultPosition: atIcon(bounds) } : { defaultPosition: "center" }),
  }).focus();
}

export function openSettings(to?: PageName) {
  Window.get("popover")?.close();
  if (to) page.set(to);
  const open = Window.get("settings");
  if (open) return open.focus();
  void Bridge.setDockIcon(true).catch(() => {});
  const win = Window.open(views.settings!, {
    id: "settings",
    kind: "normal",
    title: "Oarlo",
    defaultSize: { width: steps(205), height: steps(140) },
    minSize: { width: steps(180), height: steps(120) },
    defaultPosition: "center",
    restoreBounds: true,
    titleBar: { style: "hidden", height: steps(13), controlsOffset: { x: steps(6), y: steps(6) } },
  });
  // In the Dock while the settings window is open; a menu bar app again once it closes.
  win.on("close", () => void Bridge.setDockIcon(false).catch(() => {}));
  win.focus();
}

/** The pairing panel: on the settings window when it is open, else a small window of its own. */
export const pairingSheet = signal(false);
export function openPairing() {
  Window.get("popover")?.close();
  if (Window.get("settings")) {
    page.set("devices");
    pairingSheet.set(true);
    return Window.get("settings")!.focus();
  }
  const open = Window.get("pairing");
  if (open) return open.focus();
  Window.open(views.pairing!, {
    id: "pairing",
    kind: "normal",
    title: "Oarlo",
    defaultSize: { width: steps(90), height: steps(130) },
    sizeToContent: "height",
    resizable: false,
    minimizable: false,
    maximizable: false,
    defaultPosition: "center",
  }).focus();
}
