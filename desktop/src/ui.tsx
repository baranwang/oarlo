// The desktop app's atoms, measured from the Figma "Desktop" components (file uOnvvjM944eMYlXYfHd0Nh,
// page 141:5, section Components 146:25): sizes, paddings, type and tokens as the design sets them.
// macOS 27 controls (push buttons, switches, pop-up buttons) are drawn to the library's sizes.
import { cleanup, colorScheme, effect, Image, pixelRatio, registerFont, signal, Text, untracked, View } from "nsh";
import { nativeComponent } from "nsh";
import type { Point, PressEvent, ViewRef } from "nsh";
import { Bridge } from "oarlo-desktop";
import { Menu, Window } from "nsh/desktop";
import { t } from "nsh/i18n";
import type { JSX } from "nsh";
import { Brand, Kubai, type BrandName, type KubaiName } from "./icons";
import type { Device, Route } from "./state";

import chevron from "../assets/icons/arrow-right-s-line.svg";
import loader from "../assets/icons/loader-4-line.svg";
import warn from "../assets/icons/error-warning-fill.svg";
import upDown from "../assets/icons/expand-up-down-line.svg";
import check from "../assets/icons/check-line.svg";

export { Brand, Kubai };

/** Code and addresses are JetBrains Mono (docs/design/README.md, Fonts); bundled in assets/fonts. */
export const MONO = { fontFamily: "JetBrains Mono" } as const;
export const MONO_MEDIUM = { fontFamily: "JetBrains Mono", fontWeight: "500" } as const;
export function loadFonts() {
  for (const f of ["JetBrainsMono-Regular", "JetBrainsMono-Medium"]) void registerFont(`asset:/assets/fonts/${f}.ttf`).catch(() => {});
}

/** A Remix control icon; `class` sets its size and `tint-*` token. */
export function Icon(props: { src: any; class?: string }) {
  return <Image src={props.src} class={props.class ?? "h-4 w-4 tint-foreground"} />;
}
export const Chevron = () => <Icon src={chevron} class="h-4 w-4 tint-text-tertiary" />;
/** The macOS small indeterminate spinner (14). */
export const Spinner = (props: { size?: number }) => (
  <Image src={loader} class="animate-spin tint-text-secondary" style={{ width: props.size ?? steps(4), height: props.size ?? steps(4) }} />
);

/**
 * ROW, the height of every list and form row, in steps: 2 above and below its content, the content
 * as tall as its tallest part and at least 6 (the icon tile and the controls). A title is one line
 * of text-body (4 steps), a title over its description two lines, text-body and text-caption (4 + 4).
 * So one line makes 2 + 6 + 2 = 10 steps (40), two lines 2 + 8 + 2 = 12 (48). (`min-h-10 py-2`.)
 */

/**
 * Tailwind's spacing step, in points (nsh.json leaves tailwind.spacing at its default, 4): every
 * size in this app is a whole number of steps, as `h-1` is 4 and `h-2` is 8. `steps(n)` is n steps,
 * for the sizes code passes as numbers (icons, windows, the connection diagram).
 */
export const STEP = 4;
export const steps = (n: number) => n * STEP;

// ---- controls ----
//
// On macOS the system draws them (ext/oarlo-desktop/src/controls.rs: NSButton, NSSwitch,
// NSPopUpButton); elsewhere, and in headless tests, the app draws them after the design's
// macOS controls.

/** Whether this host gives the system's controls. */
const NATIVE = (() => {
  try {
    return Bridge.nativeControls();
  } catch {
    return false;
  }
})();
const NativeButton = nativeComponent<{ title: string; kind: string; disabled: boolean }, { press: null }>("oarlo.button", { props: ["title", "kind", "disabled"], events: ["press"] });
const NativeSwitch = nativeComponent<{ on: boolean; disabled: boolean }, { change: { on: boolean } }>("oarlo.switch", { props: ["on", "disabled"], events: ["change"] });
const NativePopup = nativeComponent<{ items: { value: string; title: string }[]; value: string; disabled: boolean }, { change: { value: string } }>("oarlo.popup", {
  props: ["items", "value", "disabled"],
  events: ["change"],
});

/**
 * A push button: `bordered` (the default), `prominent` (the accent: the window's default button),
 * `destructive`. `onPress` gets the point under the button's bottom left corner, for a menu it opens.
 * Drawn: 24 tall, 6 radius, 16 side padding, 13 medium label (the library's "Buttons").
 */
export function Button(props: {
  label: string;
  onPress: (below: Point) => void;
  kind?: "bordered" | "prominent" | "destructive";
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
  wide?: boolean;
}) {
  const kind = () => props.kind ?? "bordered";
  const off = () => props.disabled || props.loading;
  if (NATIVE) {
    let ref: ViewRef | undefined;
    const press = async () => {
      const m = await ref?.measure();
      props.onPress(m ? { x: m.pagePosition.x, y: m.pagePosition.y + m.bounds.size.height + steps(1) } : { x: 0, y: 0 });
    };
    return (
      <NativeButton
        ref={(r) => (ref = r)}
        testID={props.testID}
        accessibilityLabel={props.label}
        title={props.label}
        kind={kind()}
        disabled={!!off()}
        onPress={() => void press()}
        class={props.wide ? "self-stretch" : ""}
      />
    );
  }
  const bg = () => ({ bordered: "bg-control-fill", prominent: "bg-control", destructive: "bg-danger-fill" })[kind()];
  const fg = () => ({ bordered: "text-foreground", prominent: "text-white", destructive: "text-destructive" })[kind()];
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: !!off() }}
      onPress={(e) => !off() && props.onPress(below(e))}
      class={`h-6 flex-row items-center justify-center gap-2 rounded-lg px-4 active:opacity-75 ${bg()} ${off() ? "opacity-45" : ""} ${props.wide ? "self-stretch" : ""}`}
    >
      <If when={props.loading}>
        <Spinner size={steps(3)} />
      </If>
      <Text class={`text-body font-medium ${fg()}`}>{props.label}</Text>
    </View>
  );
}

/** A text link in the accent color ("稍后设置"). */
export const Link = (props: { label: string; onPress: () => void; testID?: string }) => (
  <Text role="button" testID={props.testID} onPress={props.onPress} class="text-body text-control active:opacity-60">
    {props.label}
  </Text>
);

/** A switch. Drawn: a 40×18 track in the accent with a 24×15 pill knob (the library's "Toggles / Switches"). */
export const Toggle = (props: { on: boolean; onChange: (on: boolean) => void; label: string; testID?: string; disabled?: boolean }) =>
  NATIVE ? (
    <NativeSwitch testID={props.testID} accessibilityLabel={props.label} on={props.on} disabled={!!props.disabled} onChange={(e) => props.onChange(e.on)} />
  ) : (
    <View
      role="switch"
      testID={props.testID}
      accessibilityLabel={props.label}
      accessibilityState={{ checked: props.on, disabled: !!props.disabled }}
      onPress={() => !props.disabled && props.onChange(!props.on)}
      class={`h-5 w-10 justify-center rounded-full px-px ${props.on ? "items-end bg-control" : "items-start bg-switch-off"} ${props.disabled ? "opacity-45" : ""}`}
    >
      <View class="h-4 w-6 rounded-full bg-white shadow-sm" />
    </View>
  );

/** A pop-up button's face (24 tall, label and the up-down chevron); the menu itself is the caller's. */
export const PopupFace = (props: { label: string; width?: number }) => (
  <View class="h-6 flex-row items-center gap-2 rounded-lg bg-control-fill pl-3 pr-2" style={props.width ? { width: props.width } : undefined}>
    <Text class="line-clamp-1 flex-1 text-body font-medium text-foreground">{props.label}</Text>
    <Icon src={upDown} class="h-4 w-4 tint-foreground" />
  </View>
);

/** A pop-up button: the system's on macOS; elsewhere a drawn face that opens the system's menu. */
export function Popup(props: { value: string; items: { value: string; title: string }[]; onChange: (v: string) => void; width?: number; label: string; testID?: string }) {
  const title = () => props.items.find((i) => i.value === props.value)?.title ?? "";
  if (NATIVE)
    return (
      <NativePopup
        testID={props.testID}
        accessibilityLabel={props.label}
        items={props.items}
        value={props.value}
        disabled={false}
        onChange={(e) => props.onChange(e.value)}
        style={props.width ? { width: props.width } : undefined}
      />
    );
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityLabel={props.label}
      accessibilityValue={{ text: title() }}
      onPress={(e) => void Menu.popup(props.items.map((i) => ({ label: i.title, checked: i.value === props.value, onSelect: () => props.onChange(i.value) })), below(e))}
    >
      <PopupFace label={title()} width={props.width} />
    </View>
  );
}

/** Where a menu opens under the control pressed: its bottom left corner, in the window's points. */
export const below = (e: PressEvent, height = steps(6)): Point => ({ x: e.pagePosition.x - e.position.x, y: e.pagePosition.y - e.position.y + height + steps(1) });

/**
 * A sheet of the settings window, as macOS 26 draws them (Finder's "Go to Folder"): a window of its
 * own, owned by it and modal (the settings window takes no input while it is open, closes it,
 * and moves it), borderless with the system's shadow and large corners, centered across the
 * settings window a fifth of the way down, the settings window dimmed behind it (SheetDim).
 */
export function SheetWindow(props: { id: string; open: boolean; onClose: () => void; width: number; children: () => JSX.Element }) {
  const at = (): Point | "parentCenter" => {
    const b = Window.get("settings")?.state()?.bounds;
    return b ? { x: Math.round(b.origin.x + (b.size.width - props.width) / 2), y: Math.round(b.origin.y + b.size.height * 0.2) } : "parentCenter";
  };
  effect(() => {
    if (!props.open) return;
    sheets.set(untracked(sheets) + 1);
    cleanup(() => sheets.set(untracked(sheets) - 1));
  });
  return (
    <Window
      id={props.id}
      open={props.open}
      onOpenChange={({ open }) => !open && props.onClose()}
      kind="dialog"
      parent="settings"
      modal
      frame="none"
      transparent
      shadow
      closeOnEscape
      sizeToContent
      resizable={false}
      movable={false}
      minimizable={false}
      maximizable={false}
      defaultPosition={untracked(at)}
    >
      {props.children}
    </Window>
  );
}

const sheets = signal(0);
/** The settings window dimmed while one of its sheets is open: put last in its root. */
export const SheetDim = () => (
  <If when={sheets() > 0}>
    <View style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, backgroundColor: colorScheme() === "dark" ? "rgba(0,0,0,0.4)" : "rgba(0,0,0,0.18)" }} />
  </If>
);

/** A small radio button (16). */
export const Radio = (props: { on: boolean }) => (
  <View class={`h-4 w-4 items-center justify-center rounded-full ${props.on ? "bg-control" : "border border-edge bg-surface"}`}>
    <If when={props.on}>
      <View class="h-2 w-2 rounded-full bg-white" />
    </If>
  </View>
);

// ---- marks ----

export type Tone = "live" | "success" | "destructive" | "idle" | "attention" | "hollow";
/** A status dot: live (in use), success (available, online), destructive (unreachable), idle, hollow (off). */
export function Dot(props: { tone: Tone; size?: number }) {
  const s = () => props.size ?? steps(2);
  const c = () => ({ live: "bg-live", success: "bg-success", destructive: "bg-destructive", idle: "bg-idle", attention: "bg-attention", hollow: "border border-idle" })[props.tone];
  return <View class={`rounded-full ${c()}`} style={{ width: s(), height: s() }} />;
}

/** A tile that holds an icon larger than itself (the design's "28 in a 24 tile"). */
export const Tile = (props: { size: number; children: JSX.Element; class?: string }) => (
  <View class={`items-center justify-center ${props.class ?? ""}`} style={{ width: props.size, height: props.size }}>
    {props.children}
  </View>
);

/** An agent mark inside its 24 bordered tile: the brand icon at 15, drawn 1.6× to fill it. */
export const AgentTile = (props: { brand: BrandName }) => (
  <View class="h-6 w-6 items-center justify-center overflow-hidden rounded-lg border border-edge bg-surface">
    <Brand name={props.brand} size={steps(6)} />
  </View>
);

export function RouteIcon(props: { route: Pick<Route, "type" | "label">; size?: number; hover?: boolean; dim?: boolean }) {
  const s = () => props.size ?? steps(7);
  const brand = (): BrandName | null => {
    const l = (props.route.label ?? "").toLowerCase();
    if (l.includes("tailscale")) return "tailscale";
    if (l.includes("wireguard")) return "wireguard";
    if (l.includes("zerotier")) return "zerotier";
    if (props.route.type === "tunnel") return "cloudflare";
    return null;
  };
  const fallback = (): KubaiName => ({ lan: "router", private: "shield", tunnel: "link", public: "globe" } as const)[props.route.type];
  return (
    <View class={props.dim ? "opacity-55" : ""}>
      <If when={brand()} else={<Kubai name={fallback()} size={s()} hover={props.hover} />}>
        {(b) => <Brand name={b()} size={s()} />}
      </If>
    </View>
  );
}

export const isTablet = (d: Pick<Device, "name">) => /ipad|tablet|平板/i.test(d.name);
export const DeviceIcon = (props: { device: Pick<Device, "name">; size?: number; hover?: boolean }) => (
  <Kubai name={isTablet(props.device) ? "tablet" : "smartphone"} size={props.size ?? steps(7)} hover={props.hover} />
);
export const HostIcon = (props: { kind?: string; size?: number; hover?: boolean }) => (
  <Kubai name={props.kind === "server" || props.kind === "linux" ? "server" : "laptop"} size={props.size ?? steps(9)} hover={props.hover} />
);

// ---- window layout ----

/** The page's toolbar: 52 tall, title 15/20 semibold, actions on the right. */
export function PageHeader(props: { title: string; right?: JSX.Element }) {
  return (
    <View class="h-13 flex-row items-center gap-3 pl-6 pr-5">
      <Text class="flex-1 text-title font-semibold text-foreground">{props.title}</Text>
      {props.right}
    </View>
  );
}

/** A group's heading: 13/18 semibold, 10 above, 4 below. */
export const GroupHeader = (props: { title: string; right?: JSX.Element }) => (
  <View class="flex-row items-center gap-2 px-1 pb-1 pt-3">
    <Text class="flex-1 text-body font-semibold text-foreground">{props.title}</Text>
    {props.right}
  </View>
);

/** A grouped form: rows on the 5% fill, 12 radius. */
export const Group = (props: { children: JSX.Element; testID?: string }) => (
  <View testID={props.testID} class="overflow-hidden rounded-xl bg-fill-hover">
    {props.children}
  </View>
);

/** A hairline under a row, from `left` to the edge. */
/** A hairline across the bottom of a row, from `left` (in steps) to the edge. */
export const Divider = (props: { left: number }) => <View class="absolute bottom-0 right-0 h-px bg-hairline" style={{ left: steps(props.left) }} />;

/**
 * A list row as the Route, Device and Agent rows draw it (in steps): 4 in, a 6 tile, 2 apart, then
 * the line (ROW, 4 to the right), a hairline from 12 (where the text starts). Hovering the row plays
 * the tile's icon (`icon(hovered)`).
 */
export function ListRow(props: {
  icon: (hovered: boolean) => JSX.Element;
  children: JSX.Element;
  below?: JSX.Element;
  onPress?: () => void;
  last?: boolean;
  testID?: string;
  label?: string;
}) {
  const hovered = signal(false);
  return (
    <View
      role={props.onPress ? "button" : undefined}
      testID={props.testID}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      class={props.onPress ? "active:bg-fill-hover" : ""}
    >
      <View class="flex-row items-center gap-2 pl-4">
        <Tile size={steps(6)}>{props.icon(hovered())}</Tile>
        <View class="min-h-10 flex-1 flex-row items-center gap-2 py-2 pr-4">{props.children}</View>
      </View>
      {props.below}
      <If when={!props.last}>
        <Divider left={12} />
      </If>
    </View>
  );
}

/** A grouped-form row: label (and description), one trailing control; 4 steps in, its height by ROW. */
export function FormRow(props: { label: string; description?: string; right?: JSX.Element; last?: boolean; testID?: string }) {
  return (
    <View testID={props.testID} class="min-h-10 flex-row items-center gap-3 px-4 py-2">
      <View class="flex-1">
        <Text class="text-body text-foreground">{props.label}</Text>
        <If when={props.description}>
          <Text class="text-caption text-text-secondary">{props.description}</Text>
        </If>
      </View>
      {props.right}
      <If when={!props.last}>
        <Divider left={4} />
      </If>
    </View>
  );
}

/** A problem in the window: red wash, the warning mark, the reason, a bordered button. */
export function ProblemRow(props: { text: string; action?: string; onAction?: () => void; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-row items-center gap-2 rounded-lg bg-destructive-surface py-2 pl-3 pr-2">
      <Icon src={warn} class="h-4 w-4 tint-destructive" />
      <Text class="flex-1 text-small text-foreground">{props.text}</Text>
      <If when={props.action}>
        <Button label={props.action!} onPress={() => props.onAction?.()} />
      </If>
    </View>
  );
}

/** A sheet over the window (Tailscale, routes, tunnel): 420 wide, 24×20 padding, 14 radius. */
export function Sheet(props: { title: string; intro?: string; children: JSX.Element; footer: JSX.Element; testID?: string }) {
  return (
    <View testID={props.testID} class="w-105 gap-4 rounded-2xl border-hairline bg-surface px-6 py-5" style={{ borderWidth: 1 / pixelRatio() }}>
      <Text class="text-body font-semibold text-foreground">{props.title}</Text>
      <If when={props.intro}>
        <Text class="-mt-2 text-caption text-text-secondary">{props.intro}</Text>
      </If>
      {props.children}
      <View class="flex-row items-center gap-2 pt-2">{props.footer}</View>
    </View>
  );
}

/** A radio card in a sheet: radio, a 28 icon, title (13 medium) and what it means (11), an optional status line. */
export function ChoiceCard(props: {
  on: boolean;
  onPress: () => void;
  icon: (hovered: boolean) => JSX.Element;
  title: string;
  detail: string;
  status?: JSX.Element;
  testID?: string;
}) {
  const hovered = signal(false);
  return (
    <View
      role="radio"
      testID={props.testID}
      accessibilityLabel={props.title}
      accessibilityState={{ checked: props.on }}
      onPress={props.onPress}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      class={`flex-row items-start gap-3 rounded-xl bg-surface px-4 py-3 ${props.on ? "border-2 border-live" : "border border-edge"}`}
    >
      <Radio on={props.on} />
      <Tile size={steps(7)}>{props.icon(hovered())}</Tile>
      <View class="flex-1 gap-1">
        <Text class="text-body font-medium text-foreground">{props.title}</Text>
        <Text class="text-caption text-text-secondary">{props.detail}</Text>
        <If when={props.status}>
          <View class="flex-row items-center gap-2 pt-1">{props.status}</View>
        </If>
      </View>
    </View>
  );
}

export const CheckMark = (props: { class?: string }) => <Icon src={check} class={props.class ?? "h-4 w-4 tint-success"} />;

// ---- words ----

export const routeTypeText = (t_: Route["type"]) => t(`route.${t_}`);
/** "Tailscale", "局域网", "隧道": the provider when known (tunnels say "隧道"). */
export const routeTitle = (r: Pick<Route, "type" | "label">) =>
  r.type === "tunnel" ? t("route.tunnel") : r.label && r.label !== "This computer" ? r.label : routeTypeText(r.type);
/** A route name the bridge reports: a provider ("Tailscale") as is, a type ("lan") in words. */
export const routeName = (label: string | null | undefined) =>
  label && ["lan", "private", "tunnel", "public"].includes(label) ? t(`route.${label as Route["type"]}`) : (label ?? "");
export const routeAddress = (url: string) => url.replace(/^\w+:\/\//, "").replace(/\/$/, "");

/** "10:42", "昨天 21:14", "12月3日". */
export function when(secs: number): string {
  const d = new Date(secs * 1000);
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  if (d.toDateString() === now.toDateString()) return time;
  if (d.toDateString() === new Date(now.getTime() - 86400000).toDateString()) return t("time.yesterday", { time });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}
export const day = (secs: number) => new Date(secs * 1000).toLocaleDateString([], { month: "short", day: "numeric" });

/** "在线 · 局域网 · 10:42 起" / "离线 · 昨天 21:14 在线". */
export const deviceLine = (d: Device) =>
  d.online ? t("dev.online", { route: routeName(d.route), time: when(d.since ?? d.last_seen) }) : t("dev.offline", { time: when(d.last_seen) });

/** A problem in words, by its code. */
export function problemText(p: { code: string; port?: number; label?: string | null; url?: string }): string {
  switch (p.code) {
    case "port_in_use":
      return t("service.port_in_use", { port: p.port ?? 7600 });
    case "tunnel_down":
      return t("problem.tunnel_down");
    case "cloudflared_missing":
      return t("problem.cloudflared_missing");
    default:
      return t("problem.route_down", { route: p.label || routeAddress(p.url ?? "") });
  }
}
