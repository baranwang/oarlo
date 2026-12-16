// Shared pieces of the phone UI. Colors are theme tokens only; the visual design
// (Figma, docs/design/mobile.md §5) is applied later.
import { Image, Text, View } from "nsh";
import { createNavStack, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import type { JSX } from "nsh";
import type { Agent, Host, Link, Request, RouteType, Status } from "./hosts";
import { hostName, links } from "./hosts";

import claude from "../assets/icons/agent-claudecode.svg";
import codex from "../assets/icons/agent-codex.svg";
import back from "../assets/icons/arrow-left-s-line.svg";
import macbook from "../assets/icons/macbook-line.svg";
import server from "../assets/icons/server-line.svg";
import terminal from "../assets/icons/terminal-box-line.svg";
import fileEdit from "../assets/icons/file-edit-line.svg";
import fileText from "../assets/icons/file-text-line.svg";
import search from "../assets/icons/search-line.svg";
import globe from "../assets/icons/global-line.svg";
import tools from "../assets/icons/tools-line.svg";

export type Route =
  | { name: "home" }
  | { name: "chat"; host: string; id: string }
  | { name: "hosts" }
  | { name: "host"; id: string }
  | { name: "route"; host: string; url: string }
  | { name: "add" };
export const nav = createNavStack<Route>([{ name: "home" }]);

export function Icon(props: { src: any; class?: string }) {
  return <Image src={props.src} class={`h-5 w-5 tint-foreground ${props.class ?? ""}`} />;
}

export const AgentMark = (props: { agent: Agent }) => <Icon src={props.agent === "codex" ? codex : claude} class="h-6 w-6" />;
export const HostMark = (props: { kind: string }) => <Icon src={props.kind === "server" || props.kind === "linux" ? server : macbook} class="h-6 w-6" />;

const TOOL_ICONS: Record<string, any> = { Bash: terminal, Edit: fileEdit, Write: fileEdit, MultiEdit: fileEdit, Read: fileText, Grep: search, Glob: search, WebFetch: globe, WebSearch: globe };
export const toolIcon = (name?: string) => TOOL_ICONS[name ?? ""] ?? tools;

export const agentName = (a: Agent) => (a === "codex" ? "Codex" : "Claude");
export const statusText = (s: Status, ended?: boolean) => t(ended ? "status.ended" : `status.${s}`);
export const routeTypeText = (r: RouteType) => t(`route.${r}`);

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
    return `${t("link.online")} · ${r?.label || (r ? routeTypeText(r.type) : "")}`;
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
  if (r.kind === "plan") return String(i.plan ?? "").split("\n").find((l: string) => l.trim()) ?? "";
  return i.command ?? i.file_path ?? i.url ?? i.description ?? i.pattern ?? JSON.stringify(i);
}

/** "Permission · Run a command", "Question · Which cookie path?" */
export const requestLine = (r: Request) =>
  `${t(`kind.${r.kind}`)} · ${r.kind === "permission" ? permissionTitle(r) : describe(r)}`;

export const shortPath = (p: string) => p.replace(/^\/(Users|home)\/[^/]+/, "~");

export const hostLabel = (id: string, all: Host[]) => {
  const h = all.find((x) => x.id === id);
  return h ? hostName(h) : "";
};

export function Page(props: { title: string; subtitle?: string; right?: JSX.Element; testID?: string; children: JSX.Element }) {
  const header = (
    <View class="h-12 flex-row items-center gap-2 border-b border-border px-3">
      <If when={nav.routes().length > 1}>
        <View role="button" accessibilityLabel="Back" onPress={() => nav.pop()} class="active:opacity-60">
          <Icon src={back} class="h-6 w-6" />
        </View>
      </If>
      <View class="flex-1">
        <Text class="line-clamp-1 text-[17px] font-semibold text-foreground">{props.title}</Text>
        <If when={props.subtitle}>
          <Text class="line-clamp-1 text-[12px] text-muted-foreground">{props.subtitle}</Text>
        </If>
      </View>
      {props.right}
    </View>
  );
  return (
    <NavPage testID={props.testID} title={props.title} header={header} headerRight={props.right} class="flex-1 bg-background">
      {props.children}
    </NavPage>
  );
}

/** A pressable capsule: `primary` filled, `danger` red, otherwise outlined. */
export function Button(props: { label: string; onPress: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; testID?: string; small?: boolean }) {
  const tone = () => (props.primary ? "bg-primary border-primary" : props.danger ? "border-destructive" : "border-border");
  const text = () => (props.primary ? "text-primary-foreground" : props.danger ? "text-destructive" : "text-foreground");
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: !!props.disabled }}
      onPress={() => !props.disabled && props.onPress()}
      class={`items-center justify-center rounded-full border ${props.small ? "px-3 py-1" : "px-4 py-2"} active:opacity-60 ${tone()} ${props.disabled ? "opacity-40" : ""}`}
    >
      <Text class={`${props.small ? "text-[13px]" : "text-[15px]"} font-medium ${text()}`}>{props.label}</Text>
    </View>
  );
}

export function StatusDot(props: { status: Status | "online" | "offline" | "connecting" }) {
  const color = () =>
    props.status === "waiting" ? "bg-amber-500" : props.status === "working" ? "bg-blue-500" : props.status === "online" ? "bg-green-500" : "bg-neutral-400";
  return <View class={`h-2 w-2 rounded-full ${color()}`} />;
}

export function Section(props: { title?: string; children: JSX.Element; footer?: string }) {
  return (
    <View class="gap-1">
      <If when={props.title}>
        <Text class="px-5 pt-4 text-[13px] text-muted-foreground">{props.title}</Text>
      </If>
      {props.children}
      <If when={props.footer}>
        <Text class="px-5 text-[12px] text-muted-foreground">{props.footer}</Text>
      </If>
    </View>
  );
}

/** A tappable row: title, detail under it, something on the right. */
export function Row(props: { title: string; detail?: string; left?: JSX.Element; right?: JSX.Element; onPress?: () => void; testID?: string; danger?: boolean }) {
  return (
    <View
      role={props.onPress ? "button" : undefined}
      testID={props.testID}
      accessibilityLabel={props.title}
      onPress={props.onPress}
      class={`min-h-12 flex-row items-center gap-3 px-5 py-2 ${props.onPress ? "active:bg-muted" : ""}`}
    >
      {props.left}
      <View class="flex-1">
        <Text class={`line-clamp-1 text-[16px] ${props.danger ? "text-destructive" : "text-foreground"}`}>{props.title}</Text>
        <If when={props.detail}>
          <Text class="line-clamp-1 text-[13px] text-muted-foreground">{props.detail}</Text>
        </If>
      </View>
      {props.right}
    </View>
  );
}

/** The online state of a host, for its marks. */
export const hostStatus = (id: string) => links()[id]?.status ?? "connecting";
