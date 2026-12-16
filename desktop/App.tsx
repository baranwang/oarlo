import { effect, mount, View } from "nsh";
import type { Bounds, Point, Size } from "nsh";
import { displays, Tray, Window } from "nsh/desktop";
import icon from "./tray.svg";
import { Panel } from "./src/Panel";
import { refresh, start, state } from "./src/state";

// A menu-bar app: no Dock icon (nsh.json `macos.activationPolicy`), and it keeps
// running with no window open (`application.quitMode`).
const size: Size = { width: 340, height: 600 };

/** Below the icon, on its display, kept inside the visible area. */
function atIcon(b: Bounds): Point {
  const d = displays().find((d) => b.origin.x >= d.bounds.origin.x && b.origin.x < d.bounds.origin.x + d.bounds.size.width) ?? displays()[0];
  if (!d) return { x: b.origin.x, y: b.origin.y + b.size.height };
  const a = d.visibleBounds;
  const x = Math.min(Math.max(b.origin.x + (b.size.width - size.width) / 2, a.origin.x), a.origin.x + a.size.width - size.width);
  return { x, y: b.origin.y + b.size.height + 4 };
}

function openPanel(bounds: Bounds | null) {
  const existing = Window.get("panel");
  if (existing) return existing.focus();
  Window.open(Panel, {
    id: "panel",
    title: "Oarlo",
    kind: bounds ? "popup" : "normal",
    defaultSize: size,
    ...(bounds ? { defaultPosition: atIcon(bounds) } : {}),
  }).focus();
}

// The icon shows how many requests wait on the user.
effect(() => {
  const waiting = state()?.status?.waiting ?? 0;
  Tray.set({
    icon,
    tooltip: "Oarlo",
    title: waiting > 0 ? [{ text: ` ${waiting}` }] : undefined,
    onClick: ({ bounds }) => openPanel(bounds),
  });
});

void start();
setInterval(() => void refresh(), 2000);

mount(() => (
  <Window id="main" open={false}>
    <View />
  </Window>
));
