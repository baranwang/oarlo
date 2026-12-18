// Shared pieces of the phone UI, after the Figma "Mobile" components (docs/design/mobile.md §5):
// ink pill buttons, inset cards on `secondary`, glass buttons for navigation, Kubai identity
// icons, brand marks for agents and networks, Remix icons for controls. Colors are tokens only.
import { AnimatedValue, Image, nativeComponent, platform, signal, Text, token, untracked, View, windowSize } from "nsh";
import { Scanner } from "oarlo-app";
import { createNavStack, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import type { HeaderItem, HeaderSystemItem, JSX } from "nsh";
import { Brand, Kubai, type BrandName, type KubaiName } from "./icons";
import { KubaiTaps } from "./kubai-motion";
import type { Agent, Host, Link, Request, Route as HostRoute, RouteType, Status } from "./hosts";
import { hostName } from "./hosts";

import back from "../assets/icons/arrow-left-s-line.svg";
import chevron from "../assets/icons/arrow-right-s-line.svg";
import grip from "../assets/icons/menu-line.svg";
import loader from "../assets/icons/loader-4-line.svg";
import terminal from "../assets/icons/terminal-box-line.svg";
import fileEdit from "../assets/icons/file-edit-line.svg";
import fileText from "../assets/icons/file-text-line.svg";
import search from "../assets/icons/search-line.svg";
import globe from "../assets/icons/global-line.svg";
import tools from "../assets/icons/tools-line.svg";

export { Brand, Kubai, KubaiTaps };

/**
 * Tailwind's spacing step, in points (nsh.json leaves tailwind.spacing at its default, 4): every size
 * in this app is a whole number of steps, as `h-1` is 4 and `h-2` is 8. `steps(n)` is n steps, for the
 * sizes code passes as numbers (icons, marks).
 */
export const STEP = 4;
export const steps = (n: number) => n * STEP;

/**
 * A control's taps, for the Kubai icons inside it (put them under `<KubaiTaps.Provider value={taps}>`):
 * each tap plays them once, as Kubai plays its icons on touch screens.
 */
export function tapCounter() {
  const taps = signal(0);
  return { taps, tapped: <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => { taps.set(untracked(taps) + 1); fn(...a); } };
}

export type Route =
  | { name: "home" }
  | { name: "chat"; host: string; id: string }
  | { name: "hosts" }
  | { name: "host"; id: string }
  | { name: "route"; host: string; url: string }
  | { name: "add" };
export const nav = createNavStack<Route>([{ name: "home" }]);

/** An iPad, or a folded-out phone: the sessions go beside the chat, and other pages stop at a readable width. */
export const wide = () => windowSize().width >= steps(150);
/** The sessions' column when `wide()`, in steps. */
export const SIDE = 84;

/** Opens a chat: where the list is beside it, the chat on screen is replaced by it, not stacked on. */
export function showChat(host: string, id: string) {
  const route: Route = { name: "chat", host, id };
  if (wide() && nav.routes().at(-1)?.name === "chat") nav.replace(route);
  else nav.push(route);
}

/** A Remix control icon, tinted by a token (`class` carries `tint-*`). */
export function Icon(props: { src: any; class?: string }) {
  return <Image src={props.src} class={`h-5 w-5 ${props.class ?? "tint-foreground"}`} />;
}

export const Chevron = () => <Icon src={chevron} class="h-5 w-5 tint-placeholder" />;
export const Spinner = (props: { class?: string }) => <Icon src={loader} class={`animate-spin ${props.class ?? "h-5 w-5 tint-muted-foreground"}`} />;

/** The agent's mark, drawn 10 steps in its 6-step box so the artwork fills it (README, Icons). */
export function AgentMark(props: { agent: Agent }) {
  return (
    <View class="h-6 w-6 items-center justify-center">
      <View class="absolute -left-2 -top-2">
        <Brand name={props.agent === "codex" ? "codex" : "claude"} size={steps(10)} />
      </View>
    </View>
  );
}

/** A host's icon: large (16 steps) on the page background, else 9 steps inside inset cards; the icon is a bit larger than its tile. */
export function HostMark(props: { kind: string; large?: boolean }) {
  const name = (): KubaiName => (props.kind === "server" || props.kind === "linux" ? "server" : "laptop");
  return (
    <View class={`items-center justify-center ${props.large ? "h-16 w-16" : "h-9 w-9"}`}>
      <Kubai name={name()} size={props.large ? steps(18) : steps(10)} />
    </View>
  );
}

/** The icon of a route: the provider's mark when known, else the route type's Kubai icon. */
export function RouteIcon(props: { route: Pick<HostRoute, "type" | "label">; size?: number }) {
  const s = () => props.size ?? steps(7);
  const brand = (): BrandName | null => {
    const l = (props.route.label ?? "").toLowerCase();
    if (l.includes("tailscale")) return "tailscale";
    if (l.includes("wireguard")) return "wireguard";
    if (l.includes("zerotier")) return "zerotier";
    if (l.includes("cloudflare") || (props.route.type === "tunnel" && !l)) return "cloudflare";
    return null;
  };
  const fallback = (): KubaiName => ({ lan: "router", private: "shield", tunnel: "link", public: "globe" } as const)[props.route.type];
  return <If when={brand()} else={<Kubai name={fallback()} size={s()} />}>{(b) => <Brand name={b()} size={s()} />}</If>;
}

const TOOL_ICONS: Record<string, any> = { Bash: terminal, Edit: fileEdit, Write: fileEdit, MultiEdit: fileEdit, Read: fileText, Grep: search, Glob: search, WebFetch: globe, WebSearch: globe };
export const toolIcon = (name?: string) => TOOL_ICONS[name ?? ""] ?? tools;

export const agentName = (a: Agent) => (a === "codex" ? "Codex" : "Claude");
export const statusText = (s: Status, ended?: boolean) => t(ended ? "status.ended" : `status.${s}`);
export const routeTypeText = (r: RouteType) => t(`route.${r}`);
/** "Tailscale", "Local network": the provider when known, else the type. */
export const routeTitle = (r: Pick<HostRoute, "type" | "label">) => (r.label && r.label !== "This computer" ? r.label : routeTypeText(r.type));
export const routeAddress = (url: string) => url.replace(/^\w+:\/\//, "").replace(/\/$/, "");
export const routeHost = (url: string) => routeAddress(url).split(/[/:]/)[0];

/** "5m", "2h", "now" */
export function ago(ms: number): string {
  const m = Math.floor((Date.now() - ms) / 60000);
  if (m < 1) return t("time.now");
  if (m < 60) return t("time.m", { n: m });
  if (m < 60 * 24) return t("time.h", { n: Math.floor(m / 60) });
  return t("time.d", { n: Math.floor(m / 1440) });
}

/** "Online · Local network", "Offline · Retrying", "Connecting…" */
export function linkText(h: Host, l?: Link): string {
  if (!l || l.status === "connecting") return t("link.connecting");
  if (l.status === "online") {
    const r = h.routes.find((x) => x.url === l.route);
    return r ? `${t("link.online")} · ${routeTitle(r)}` : t("link.online");
  }
  return `${t("link.offline")} · ${l.seen ? t("link.seen", { ago: ago(l.seen) }) : t("link.retrying")}`;
}

/** A permission's title: "Run a command", "Edit a file"… */
export function permissionTitle(r: Request): string {
  const n = r.tool_name;
  if (n === "Bash" || n === "commandExecution") return t("perm.command");
  if (["Edit", "Write", "MultiEdit", "NotebookEdit", "fileChange"].includes(n)) return t("perm.edit");
  if (n === "WebFetch" || n === "WebSearch") return t("perm.fetch");
  return t("perm.other", { tool: n });
}

/** What a request is about, in one line. */
export function describe(r: Request): string {
  const i = r.tool_input ?? {};
  if (r.kind === "question") return i.questions?.[0]?.question ?? "";
  if (r.kind === "plan") return String(i.plan ?? "").split("\n").find((l: string) => l.trim())?.replace(/^#+\s*/, "") ?? "";
  return i.command ?? i.file_path ?? i.url ?? i.description ?? i.pattern ?? JSON.stringify(i);
}

/** "Permission · Run a command", "Question · Which cookie path?" */
export const requestLine = (r: Request) => `${t(`kind.${r.kind}`)} · ${r.kind === "permission" ? permissionTitle(r) : describe(r)}`;
export const requestIcon = (k: Request["kind"]): KubaiName => (k === "question" ? "circle-help" : k === "plan" ? "list-checks" : "key-round");

export const shortPath = (p: string) => p.replace(/^\/(Users|home)\/[^/]+/, "~");
export const hostLabel = (id: string, all: Host[]) => {
  const h = all.find((x) => x.id === id);
  return h ? hostName(h) : "";
};

/** A round glass button for navigation (back, hosts). */
export function GlassButton(props: { onPress: () => void; label: string; testID?: string; children: JSX.Element }) {
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class={`h-11 w-11 items-center justify-center rounded-full active:opacity-60 ${IOS ? "" : "bg-secondary"}`}
      style={IOS ? { glassEffect: "regular" } : undefined}
    >
      {props.children}
    </View>
  );
}

/** The drawn header's back button (the web build), on pages with one below them. */
export const BackButton = () => (
  <If when={nav.routes().length > 1}>
    <GlassButton label={t("nav.back")} onPress={() => nav.pop()} testID="back">
      <Icon src={back} class="h-6 w-6 tint-foreground" />
    </GlassButton>
  </If>
);

/**
 * A pushed page: glass back button, a centered title (or a leading title and subtitle for a
 * chat), and an optional trailing control. iOS and Android show their own header.
 */
/** A button in a page's header: UIKit's own bar button on iOS (a system item, an SF Symbol or a label, in iOS 26's glass), a small button elsewhere. */
export type HeaderAction = { key: string; label: string; system?: HeaderSystemItem; symbol?: string; onPress: () => void };

/**
 * A page of the stack. On iOS and Android the system header shows its title (`large`: UIKit's large
 * title, which shrinks into the bar as the content scrolls under it), the system back button and
 * `actions`; on the web the app draws a header with the same parts.
 */
/** `full`: use the whole width (a page with the sessions beside it); else `wide()` screens center it at a readable width. */
export function Page(props: { title: string; subtitle?: string; actions?: HeaderAction[]; large?: boolean; full?: boolean; testID?: string; children: JSX.Element }) {
  const buttons = () => (
    <View class="flex-row items-center gap-2">
      <Each of={props.actions ?? []}>{(a) => <Button small label={a().label} onPress={a().onPress} testID={a().key} />}</Each>
    </View>
  );
  const titles = () => (
    <View class="items-center">
      <Text class="line-clamp-1 text-subheadline font-semibold text-foreground">{props.title}</Text>
      <If when={props.subtitle}>
        <Text class="line-clamp-1 text-caption text-muted-foreground">{props.subtitle}</Text>
      </If>
    </View>
  );
  const header = (
    <View class="h-14 flex-row items-center gap-3 px-4">
      <BackButton />
      <View class="flex-1">{titles()}</View>
      <View class="min-w-11 items-end">{buttons()}</View>
    </View>
  );
  return (
    <NavPage
      testID={props.testID}
      title={props.title}
      headerLargeTitle={props.large}
      headerTitle={props.subtitle ? titles() : undefined}
      // One set of controls: the system header's on phones, the drawn header elsewhere.
      header={MOBILE ? undefined : header}
      headerRight={MOBILE && props.actions?.length ? buttons() : undefined}
      ios={{
        headerRightItems: (props.actions ?? []).map((a): HeaderItem =>
          a.system ? { key: a.key, systemItem: a.system, label: a.label, onPress: a.onPress } : a.symbol ? { key: a.key, symbol: a.symbol, label: a.label, onPress: a.onPress } : { key: a.key, label: a.label, onPress: a.onPress },
        ),
      }}
      class="flex-1 bg-background"
    >
      <If when={wide() && !props.full} else={props.children}>
        <View class="flex-1 items-center">
          <View class="w-full max-w-160 flex-1">{props.children}</View>
        </View>
      </If>
    </NavPage>
  );
}

/** iOS draws the system's glass (glassEffect); Android and the web take Material 3's filled containers instead. */
export const IOS = platform.os === "ios";
/** Phones show the system header (NavPage's title and slots); the web build draws its own. */
const MOBILE = platform.os === "ios" || platform.os === "android";

/** Whether this host draws the system's buttons (app/ext/oarlo-app: UIKit's, on iOS 26's glass). */
const NATIVE = (() => {
  try {
    return Scanner.nativeControls();
  } catch {
    return false;
  }
})();
const NativeButton = nativeComponent<{ title: string; kind: string; size: string; disabled: boolean; loading: boolean; tint: string; tintText: string }, { press: null }>("oarlo.button", {
  props: ["title", "kind", "size", "disabled", "loading", "tint", "tintText"],
  events: ["press"],
});

/**
 * Buttons: `primary` (the brand, one per surface), the default, `plain` (text link), `danger`; `small` is
 * the in-card size; `loading` shows a spinner and does nothing. On iOS they are UIKit's (prominent
 * glass, glass, plain, glass in red); on Android and the web, Material 3's (filled, filled tonal,
 * text, error).
 */
export function Button(props: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  plain?: boolean;
  danger?: boolean;
  disabled?: boolean;
  loading?: boolean;
  small?: boolean;
  testID?: string;
}) {
  const off = () => props.disabled || props.loading;
  if (NATIVE)
    return (
      <NativeButton
        testID={props.testID}
        accessibilityLabel={props.label}
        title={props.label}
        kind={props.primary ? "primary" : props.plain ? "plain" : props.danger ? "danger" : "bordered"}
        size={props.small ? "small" : "large"}
        disabled={!!props.disabled}
        loading={!!props.loading}
        tint={token("brand")}
        tintText={token("brand-foreground")}
        onPress={() => !off() && props.onPress()}
        class={props.small ? "" : "self-stretch"}
      />
    );
  // Material 3's common buttons (Android, and the web build): filled for the primary one, outlined for
  // the others (they sit on cards as often as on the page, where a tonal fill would vanish), text for
  // `plain`, the error role for `danger`; 40 (small) or 56 tall, fully rounded, the label in 14 or 16
  // medium. Disabled: the on-surface color at 10% and 40%.
  const box = () =>
    off() && !props.plain
      ? props.primary
        ? "bg-foreground/10"
        : "border border-foreground/10"
      : props.plain
        ? ""
        : props.primary
          ? "bg-brand"
          : props.danger
            ? "border border-destructive"
            : "border border-border";
  const text = () =>
    off() ? "text-foreground/40" : props.primary ? "text-brand-foreground" : props.danger ? "text-destructive" : "text-foreground";
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: !!off() }}
      onPress={() => !off() && props.onPress()}
      class={`flex-row items-center justify-center gap-2 rounded-full active:opacity-90 ${props.small ? "h-10" : "h-14"} ${props.plain ? "px-3" : props.small ? "px-4" : "px-6"} ${box()}`}
    >
      <If when={props.loading}>
        <Spinner class="h-4 w-4 tint-muted-foreground" />
      </If>
      <Text class={`font-medium ${props.small ? "text-label" : "text-callout"} ${text()}`}>{props.label}</Text>
    </View>
  );
}

export function StatusDot(props: { status: Status | "online" | "offline" | "connecting" }) {
  const color = () =>
    props.status === "waiting" ? "bg-attention" : props.status === "working" ? "bg-live" : props.status === "online" ? "bg-success" : "bg-idle";
  return <View class={`h-2 w-2 rounded-full ${color()}`} />;
}

/** The count of waiting requests: a small attention circle. */
export const CountBadge = (props: { n: number }) => (
  <View class="h-5 min-w-5 items-center justify-center rounded-full bg-attention px-2">
    <Text class="text-caption font-semibold text-attention-foreground">{props.n}</Text>
  </View>
);

/** A section: header above an inset card, footer below it. */
export function Section(props: { title?: string; right?: JSX.Element; footer?: string; children: JSX.Element; testID?: string }) {
  return (
    <View class="gap-2 px-5" testID={props.testID}>
      <If when={props.title || props.right}>
        <View class="flex-row items-center px-4 pt-2">
          <Text class="flex-1 text-footnote font-semibold text-muted-foreground">{props.title ?? ""}</Text>
          {props.right}
        </View>
      </If>
      <View class="overflow-hidden rounded-3xl bg-secondary">{props.children}</View>
      <If when={props.footer}>
        <Text class="px-4 text-footnote text-muted-foreground">{props.footer}</Text>
      </If>
    </View>
  );
}

/** How long the rows a dragged row passes take to move aside, and it to land (ms). */
const ASIDE_MS = 200;

/**
 * iOS's reordering: a row's handle (≡) drags it, the rows it passes move aside, and it lands where
 * it's let go: `onMove(key, to)`, its new index. VoiceOver moves it with the handle's actions.
 * The rows are as tall as each other (the dragged one's height is the step).
 */
export function ReorderList<T>(props: {
  items: T[];
  key: (x: T) => string;
  label: (x: T) => string;
  onMove: (key: string, to: number) => void;
  children: (x: T, handle: JSX.Element, last: boolean) => JSX.Element;
}) {
  const offsets = new Map<string, AnimatedValue>();
  const offset = (k: string) => {
    let v = offsets.get(k);
    if (!v) offsets.set(k, (v = new AnimatedValue(0)));
    return v;
  };
  const dragging = signal<string | null>(null);
  let height = 0;
  let from = 0;
  let to = 0;
  let y0 = 0;
  const keys = () => props.items.map(props.key);
  const start = (k: string, y: number) => {
    from = to = keys().indexOf(k);
    y0 = y;
    dragging.set(k);
  };
  const move = (k: string, y: number) => {
    const dy = y - y0;
    offset(k).set(dy);
    const next = Math.max(0, Math.min(keys().length - 1, from + Math.round(dy / (height || 1))));
    if (next === to) return;
    to = next;
    keys().forEach((other, i) => {
      if (i !== from) void offset(other).timing(from < i && i <= to ? -height : to <= i && i < from ? height : 0, { duration: ASIDE_MS });
    });
  };
  const end = async (k: string) => {
    if (dragging() !== k) return;
    await offset(k).timing((to - from) * height, { duration: ASIDE_MS });
    // The new order and the offsets back to 0 land in the same commit.
    if (to !== from) props.onMove(k, to);
    for (const v of offsets.values()) v.set(0);
    dragging.set(null);
  };
  const step = (k: string, by: number) => {
    const j = keys().indexOf(k) + by;
    if (j >= 0 && j < keys().length) props.onMove(k, j);
  };
  const handle = (x: T) => {
    const k = props.key(x);
    return (
      <View
        testID={`drag-${k}`}
        accessibilityLabel={t("order.drag", { name: props.label(x) })}
        accessibilityActions={[{ name: "up", label: t("order.up") }, { name: "down", label: t("order.down") }]}
        onAccessibilityAction={(e) => step(k, e.actionName === "up" ? -1 : 1)}
        onStartShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          start(k, e.pageY);
          return true;
        }}
        onResponderMove={(e) => move(k, e.pageY)}
        onResponderRelease={() => void end(k)}
        onResponderTerminate={() => void end(k)}
        class="h-10 w-10 items-center justify-center"
      >
        <Icon src={grip} class="h-6 w-6 tint-muted-foreground" />
      </View>
    );
  };
  return (
    <Each of={props.items} key={props.key}>
      {(x, i) => (
        <View
          onLayout={(e) => (height = e.bounds.size.height)}
          class={`bg-secondary ${dragging() === props.key(x()) ? "z-10 shadow-lg" : ""}`}
          style={{ transform: [{ translateY: offset(props.key(x())) }] }}
        >
          {props.children(x(), handle(x()), i() === props.items.length - 1)}
        </View>
      )}
    </Each>
  );
}

/** A row in an inset card: leading icon, title and detail, something trailing; a hairline under all but the last. */
export function Row(props: {
  title: string;
  detail?: string;
  mono?: boolean;
  left?: JSX.Element;
  right?: JSX.Element;
  value?: string;
  chevron?: boolean;
  onPress?: () => void;
  testID?: string;
  danger?: boolean;
  last?: boolean;
}) {
  const { taps, tapped } = tapCounter();
  return (
    <View
      role={props.onPress ? "button" : undefined}
      testID={props.testID}
      accessibilityLabel={props.title}
      onPress={props.onPress ? tapped(() => props.onPress?.()) : undefined}
      class={`min-h-12 flex-row items-center gap-3 px-4 py-3 ${props.onPress ? "active:bg-border" : ""}`}
    >
      <KubaiTaps.Provider value={taps}>{props.left}</KubaiTaps.Provider>
      <View class="flex-1 ">
        <Text class={`line-clamp-1 text-body ${props.danger ? "text-destructive" : "text-foreground"}`}>{props.title}</Text>
        <If when={props.detail}>
          <Text class={`line-clamp-1 text-footnote text-muted-foreground ${props.mono ? "font-mono" : ""}`}>{props.detail}</Text>
        </If>
      </View>
      <If when={props.value}>
        <Text class="line-clamp-1 text-body text-muted-foreground">{props.value}</Text>
      </If>
      {props.right}
      <If when={props.chevron}>
        <Chevron />
      </If>
      <If when={!props.last}>
        <View class={`absolute bottom-0 right-0 h-px bg-border ${props.left ? "left-16" : "left-4"}`} />
      </If>
    </View>
  );
}
