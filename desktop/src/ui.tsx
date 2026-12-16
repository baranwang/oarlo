// Shared pieces of the desktop app, after the Figma "Desktop" components (docs/design/desktop.md §9):
// macOS density (13pt text, 24–28pt controls, grouped forms on a 5% fill), system-blue
// controls, Kubai identity icons, brand marks for networks and agents. Colors are tokens only.
import { Image, Text, View } from "nsh";
import { t } from "nsh/i18n";
import type { JSX } from "nsh";
import { Brand, Kubai, type BrandName, type KubaiName } from "./icons";
import type { Device, Route } from "./state";

import chevron from "../assets/icons/arrow-right-s-line.svg";
import loader from "../assets/icons/loader-4-line.svg";

export { Brand, Kubai };

export function Icon(props: { src: any; class?: string }) {
  return <Image src={props.src} class={`h-4 w-4 ${props.class ?? "tint-foreground"}`} />;
}
export const Chevron = () => <Icon src={chevron} class="h-4 w-4 tint-text-tertiary" />;
export const Spinner = (props: { class?: string }) => <Icon src={loader} class={`animate-spin ${props.class ?? "h-4 w-4 tint-text-secondary"}`} />;

/** A macOS push button: plain (gray), `primary` (blue), `danger` (red on a red wash). */
export function Button(props: { label: string; onPress: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; loading?: boolean; testID?: string; wide?: boolean }) {
  const off = () => props.disabled || props.loading;
  const tone = () => (props.primary ? "bg-control" : props.danger ? "bg-destructive-surface" : "bg-fill-selected");
  const text = () => (props.primary ? "text-white" : props.danger ? "text-destructive" : "text-foreground");
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: !!off() }}
      onPress={() => !off() && props.onPress()}
      class={`h-6 flex-row items-center justify-center gap-1.5 rounded-[6px] px-3 active:opacity-70 ${tone()} ${off() ? "opacity-50" : ""} ${props.wide ? "self-stretch" : ""}`}
    >
      <If when={props.loading}>
        <Spinner class={`h-3 w-3 ${props.primary ? "tint-white" : "tint-text-secondary"}`} />
      </If>
      <Text class={`text-[13px] font-medium ${text()}`}>{props.label}</Text>
    </View>
  );
}

/** A text link in the control color ("Set up later", "Check again"). */
export const Link = (props: { label: string; onPress: () => void; testID?: string; bold?: boolean }) => (
  <Text role="button" testID={props.testID} onPress={props.onPress} class={`text-[13px] text-control active:opacity-60 ${props.bold ? "font-semibold" : ""}`}>
    {props.label}
  </Text>
);

/** A macOS-style switch in the control color (drawn, so it reads the same in every host and in tests). */
export const Toggle = (props: { on: boolean; onChange: (on: boolean) => void; label: string; testID?: string; disabled?: boolean }) => (
  <View
    role="switch"
    testID={props.testID}
    accessibilityLabel={props.label}
    accessibilityState={{ checked: props.on, disabled: !!props.disabled }}
    onPress={() => !props.disabled && props.onChange(!props.on)}
    class={`h-[18px] w-8 justify-center rounded-full px-[2px] ${props.on ? "items-end bg-control" : "items-start bg-fill-track"} ${props.disabled ? "opacity-50" : ""}`}
  >
    <View class="h-[14px] w-[14px] rounded-full bg-white shadow-sm" />
  </View>
);

export function Dot(props: { tone: "success" | "live" | "destructive" | "idle" }) {
  const c = { success: "bg-success", live: "bg-live", destructive: "bg-destructive", idle: "bg-idle" }[props.tone];
  return <View class={`h-1.5 w-1.5 rounded-full ${c}`} />;
}

/** A page's title row, with its actions on the right. */
export function PageHeader(props: { title: string; right?: JSX.Element }) {
  return (
    <View class="h-11 flex-row items-center px-5">
      <Text class="flex-1 text-[13px] font-semibold text-foreground">{props.title}</Text>
      {props.right}
    </View>
  );
}

/** A group's heading above it ("Routes", "Devices"). */
export const GroupTitle = (props: { title: string; right?: JSX.Element }) => (
  <View class="flex-row items-center px-1 pb-1.5 pt-3">
    <Text class="flex-1 text-[13px] font-semibold text-foreground">{props.title}</Text>
    {props.right}
  </View>
);

/** A grouped form box: rows on a light fill, hairlines between them. */
export const Group = (props: { children: JSX.Element; testID?: string }) => (
  <View testID={props.testID} class="overflow-hidden rounded-[10px] bg-fill-hover">
    {props.children}
  </View>
);

/** A row of a group: icon, title (with an inline note), detail under it, then trailing content. */
export function Row(props: {
  title: string;
  note?: string;
  detail?: string;
  icon?: JSX.Element;
  right?: JSX.Element;
  onPress?: () => void;
  chevron?: boolean;
  last?: boolean;
  testID?: string;
  dim?: boolean;
}) {
  return (
    <View
      role={props.onPress ? "button" : undefined}
      testID={props.testID}
      accessibilityLabel={props.title}
      onPress={props.onPress}
      class={`min-h-9 flex-row items-center gap-2.5 px-3 py-2 ${props.onPress ? "hover:bg-fill-hover active:bg-fill-selected" : ""} ${props.dim ? "opacity-60" : ""}`}
    >
      {props.icon}
      <View class="flex-1 gap-0.5">
        <Text class="line-clamp-1 text-[13px] text-foreground">
          {props.title}
          <If when={props.note}>
            <Text class="text-[11px] text-text-tertiary">{"  "}{props.note}</Text>
          </If>
        </Text>
        <If when={props.detail}>
          <Text class="line-clamp-2 text-[11px] text-text-secondary">{props.detail}</Text>
        </If>
      </View>
      {props.right}
      <If when={props.chevron}>
        <Chevron />
      </If>
      <If when={!props.last}>
        <View class={`absolute bottom-0 right-0 h-px bg-hairline ${props.icon ? "left-10" : "left-3"}`} />
      </If>
    </View>
  );
}

/** A red problem line: why, and the fix. */
export function ProblemRow(props: { text: string; action?: string; onAction?: () => void; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-row items-center gap-2 rounded-[8px] bg-destructive-surface px-3 py-2">
      <View class="h-3.5 w-3.5 items-center justify-center rounded-full bg-destructive">
        <Text class="text-[9px] font-bold text-white">!</Text>
      </View>
      <Text class="flex-1 text-[12px] text-foreground">{props.text}</Text>
      <If when={props.action}>
        <Button label={props.action!} onPress={() => props.onAction?.()} />
      </If>
    </View>
  );
}

export const routeTypeText = (t_: Route["type"]) => t(`route.${t_}`);
/** "Tailscale", "Local network", "Tunnel": the provider when known (tunnels say "Tunnel"). */
export const routeTitle = (r: Pick<Route, "type" | "label">) =>
  r.type === "tunnel" ? t("route.tunnel") : r.label && r.label !== "This computer" ? r.label : routeTypeText(r.type);
/** A route name the bridge reports: a provider ("Tailscale") as is, a type ("lan") in words. */
export const routeName = (label: string | null | undefined) =>
  label && ["lan", "private", "tunnel", "public"].includes(label) ? t(`route.${label as Route["type"]}`) : (label ?? "");
export const routeAddress = (url: string) => url.replace(/^\w+:\/\//, "").replace(/\/$/, "");

export function RouteIcon(props: { route: Pick<Route, "type" | "label">; size?: number }) {
  const s = () => props.size ?? 22;
  const brand = (): BrandName | null => {
    const l = (props.route.label ?? "").toLowerCase();
    if (l.includes("tailscale")) return "tailscale";
    if (l.includes("wireguard")) return "wireguard";
    if (l.includes("zerotier")) return "zerotier";
    if (props.route.type === "tunnel") return "cloudflare";
    return null;
  };
  const fallback = (): KubaiName => ({ lan: "router", private: "shield", tunnel: "link", public: "globe" } as const)[props.route.type];
  return <If when={brand()} else={<Kubai name={fallback()} size={s()} />}>{(b) => <Brand name={b()} size={s()} />}</If>;
}

export const DeviceIcon = (props: { device: Pick<Device, "name">; size?: number }) => (
  <Kubai name={/ipad|tablet|平板/i.test(props.device.name) ? "tablet" : "smartphone"} size={props.size ?? 20} />
);

export const HostIcon = (props: { kind?: string; size?: number }) => (
  <Kubai name={props.kind === "server" || props.kind === "linux" ? "server" : "laptop"} size={props.size ?? 28} />
);

/** "10:42", "yesterday 21:14", "Dec 3". */
export function when(secs: number): string {
  const d = new Date(secs * 1000);
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  if (d.toDateString() === now.toDateString()) return time;
  const y = new Date(now.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return t("time.yesterday", { time });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}
export const day = (secs: number) => new Date(secs * 1000).toLocaleDateString([], { month: "short", day: "numeric" });

/** A device's status line: "Online · Local network · since 10:42" or "Offline · last seen yesterday 21:14". */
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
