// The settings window, 820×560. docs/design/desktop.md §5; Figma Desktop "窗口" (155:997).
// Sidebar: Window / Sidebar 150:306, as a plain full-height pane (the user asked for no card),
// white in light mode and one step lighter than the content in dark mode, with a one-pixel edge;
// content: a 52 toolbar, then a body 24 in. Routes live in Routes.tsx, the pairing panel in PairPanel.tsx.
import { Canvas, cleanup, Clipboard, colorScheme, Image, pixelRatio, Scroll, signal, Storage, Text, View } from "nsh";
import type { CanvasRenderingContext2D } from "nsh";
import { AlertDialog, Input } from "nsh/base";
import { Application } from "nsh/desktop";
import { setLocale, t } from "nsh/i18n";
import { act, finishSetup, problems, request, serviceOn, setupDone, state, type Device } from "./state";
import {
  AgentTile, Brand, Button, Chevron, Dot, DeviceIcon, deviceLine, day, FormRow, Group, GroupHeader, HostIcon, Icon, isTablet,
  Kubai, Link, ListRow, MONO, PageHeader, Popup, ProblemRow, SheetDim, SheetWindow, problemText, routeAddress, routeName, routeTitle, Tile, Toggle, steps } from "./ui";
import { page, pairingSheet, type PageName } from "./windows";
import { PairPanel } from "./PairPanel";
import { RoutesPage, RouteRows } from "./Routes";
import type { KubaiName } from "./icons";

import phoneLine from "../assets/icons/smartphone-line.svg";
import tabletLine from "../assets/icons/tablet-line.svg";
import macbookLine from "../assets/icons/macbook-line.svg";
import allowedIcon from "../assets/icons/checkbox-circle-line.svg";
import deniedIcon from "../assets/icons/close-circle-line.svg";
import answeredIcon from "../assets/icons/question-answer-line.svg";
import sentIcon from "../assets/icons/send-plane-line.svg";
import stoppedIcon from "../assets/icons/stop-circle-line.svg";
import connectedIcon from "../assets/icons/links-line.svg";
import disconnectedIcon from "../assets/icons/link-unlink.svg";
import checkIcon from "../assets/icons/check-line.svg";

// ---- sidebar (150:306) ----

const NAV: { id: PageName; icon: KubaiName }[][] = [
  [{ id: "overview", icon: "layout-dashboard" }],
  [
    { id: "devices", icon: "tablet-smartphone" },
    { id: "routes", icon: "route" },
    { id: "agents", icon: "bot" },
  ],
  [
    { id: "activity", icon: "history" },
    { id: "general", icon: "settings" },
  ],
];

const routeProblems = () => problems().filter((p) => p.code !== "port_in_use").length;

/** A page in the sidebar: 30 tall, 8 in, a 20 tile with the 24 icon; the icon plays on hover. */
function SidebarItem(props: { id: PageName; icon: KubaiName }) {
  const hovered = signal(false);
  const selected = () => page() === props.id;
  return (
    <View
      role="tab"
      testID={`nav-${props.id}`}
      accessibilityLabel={t(`nav.${props.id}`)}
      accessibilityState={{ selected: selected() }}
      onPress={() => page.set(props.id)}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      class={`h-8 flex-row items-center gap-2 rounded-lg px-2 ${selected() ? "bg-fill-selected" : ""}`}
    >
      <Tile size={steps(5)}>
        <Kubai name={props.icon} size={steps(6)} hover={hovered()} />
      </Tile>
      <Text class="flex-1 text-body text-foreground">{t(`nav.${props.id}`)}</Text>
      <If when={props.id === "routes" && routeProblems() > 0}>
        <View class="h-4 min-w-4 items-center justify-center rounded-lg bg-destructive px-1">
          <Text class="text-caption font-semibold text-white">{routeProblems()}</Text>
        </View>
      </If>
    </View>
  );
}

function Sidebar() {
  const st = () => state();
  const hostHover = signal(false);
  return (
    <View
      class="w-54 border-edge bg-sidebar px-4 pb-3 pt-5"
      // One device pixel along its edge: 0.5 on a Retina screen.
      style={{ borderRightWidth: 1 / pixelRatio() }}
      desktop={{ windowDrag: true }}
    >
      {/* The system's traffic lights sit here (titleBar.controlsOffset in windows.ts), then 18. */}
      <View class="h-5" />
      <View class="h-5" />
      <View onMouseEnter={() => hostHover.set(true)} onMouseLeave={() => hostHover.set(false)} class="flex-row items-center gap-2 px-2 py-1">
        <Tile size={steps(8)}>
          <HostIcon kind={st()?.status?.host.kind} size={steps(9)} hover={hostHover()} />
        </Tile>
        <View class="flex-1 gap-px">
          <Text class="line-clamp-1 text-body font-semibold text-foreground">{st()?.status?.host.name ?? "Oarlo"}</Text>
          <View class="flex-row items-center gap-1">
            <Dot tone={serviceOn() ? "success" : "idle"} />
            <Text class="text-caption text-text-secondary">{serviceOn() ? t("service.running_short") : t("service.off")}</Text>
          </View>
        </View>
      </View>
      <View class="h-3" />
      <Each of={NAV}>
        {(group, i) => (
          <>
            <If when={i() > 0}>
              <View class="h-2" />
            </If>
            <Each of={group()}>{(n) => <SidebarItem id={n().id} icon={n().icon} />}</Each>
          </>
        )}
      </Each>
    </View>
  );
}

/** A page's scrolling body: 24 in, 2 above, 24 below, 6 between blocks. */
const Body = (props: { children: any }) => (
  <Scroll class="flex-1" contentClass="gap-2 px-6 pb-6">
    {props.children}
  </Scroll>
);

// ---- overview (155:998) ----

/** The diagram's line colors (Canvas draws with values): live, the idle line, destructive. */
const ink = () =>
  colorScheme() === "dark"
    ? { live: "#2b7fff", idle: "rgba(245,245,245,0.28)", bad: "#ff6467" }
    : { live: "#2b7fff", idle: "rgba(24,24,27,0.22)", bad: "#e7000b" };

/**
 * Connection Diagram (151:401), 516×128: devices (124×40) — routes (112×28) — this host (a 60
 * circle) — agents (116×28). The route in use is a solid live line, usable ones dashed, broken ones red.
 */
function Diagram() {
  // In spacing steps: 129 × 32 (516 × 128).
  const W = steps(129);
  const H = steps(32);
  const DEV = { w: steps(31), h: steps(10), step: steps(14) };
  const ROUTE = { x: steps(40), w: steps(28), h: steps(7), step: steps(12) };
  const HOST = { x: steps(77), y: steps(8), d: steps(16) };
  const AGENT = { x: steps(100), w: steps(29), h: steps(7), step: steps(12) };
  const devices = () => (state()?.devices ?? []).slice(0, 2);
  const routes = () => (state()?.routes ?? []).filter((r) => !r.off).slice(0, 3);
  const agents = () => {
    const a = state()?.agents;
    const out: { name: string; brand: "claude" | "codex" }[] = [];
    if (a?.claude.plugin || a?.claude.cli) out.push({ name: "Claude Code", brand: "claude" });
    if (a?.chatgpt.installed) out.push({ name: "Codex", brand: "codex" });
    if (a?.codex_cli) out.push({ name: "Codex CLI", brand: "codex" });
    return out.slice(0, 3);
  };
  const cy = (i: number, n: number, step: number) => H / 2 + (i - (n - 1) / 2) * step;
  const hostCy = HOST.y + HOST.d / 2;
  const draw = (cx: CanvasRenderingContext2D) => {
    const c = ink();
    const curve = (x1: number, y1: number, x2: number, y2: number, color: string, dashed: boolean) => {
      cx.beginPath();
      cx.setLineDash(dashed ? [3, 3] : []);
      cx.strokeStyle = color;
      cx.lineWidth = dashed ? 1 : 1.5;
      cx.moveTo(x1, y1);
      const m = (x1 + x2) / 2;
      cx.bezierCurveTo(m, y1, m, y2, x2, y2);
      cx.stroke();
    };
    const rs = routes();
    devices().forEach((d, i) => {
      rs.forEach((r, j) => {
        const used = d.online && r.state === "in_use" && routeName(d.route) === routeTitle(r);
        curve(DEV.w, cy(i, devices().length, DEV.step), ROUTE.x, cy(j, rs.length, ROUTE.step), used ? c.live : c.idle, !used);
      });
    });
    rs.forEach((r, j) => {
      const tone = r.state === "unreachable" ? c.bad : r.state === "in_use" ? c.live : c.idle;
      curve(ROUTE.x + ROUTE.w, cy(j, rs.length, ROUTE.step), HOST.x, hostCy, tone, r.state !== "in_use");
    });
    agents().forEach((_, k) => curve(HOST.x + HOST.d, hostCy, AGENT.x, cy(k, agents().length, AGENT.step), c.idle, false));
  };
  return (
    <View testID="diagram" style={{ width: W, height: H }} class="self-center">
      <Canvas draw={draw} style={{ position: "absolute", left: 0, top: 0, width: W, height: H }} />
      <Each of={devices()} key={(d) => d.id}>
        {(d, i) => (
          <View
            style={{ position: "absolute", left: 0, top: cy(i(), devices().length, DEV.step) - DEV.h / 2, width: DEV.w, height: DEV.h }}
            class="flex-row items-center gap-1 overflow-hidden rounded-lg border border-edge bg-surface pl-2 pr-2"
          >
            <Icon src={isTablet(d()) ? tabletLine : phoneLine} class={`h-4 w-4 ${d().online ? "tint-foreground" : "tint-text-secondary"}`} />
            <View class="flex-1 gap-px">
              <Text class={`line-clamp-1 text-small ${d().online ? "text-foreground" : "text-text-secondary"}`}>{d().name}</Text>
              <View class="flex-row items-center gap-1">
                <Dot tone={d().online ? "success" : "idle"} size={steps(1)} />
                <Text class={`text-tiny ${d().online ? "text-text-secondary" : "text-text-tertiary"}`}>{d().online ? t("dev.state_online") : t("dev.state_offline")}</Text>
              </View>
            </View>
          </View>
        )}
      </Each>
      <Each of={routes()} key={(r) => r.url}>
        {(r, j) => (
          <View
            style={{ position: "absolute", left: ROUTE.x, top: cy(j(), routes().length, ROUTE.step) - ROUTE.h / 2, width: ROUTE.w, height: ROUTE.h }}
            class={`flex-row items-center gap-2 overflow-hidden rounded-lg border px-2 ${
              r().state === "unreachable" ? "border-destructive bg-destructive-surface" : r().state === "in_use" ? "border-live bg-live-surface" : "border-edge bg-surface"
            }`}
          >
            <Dot tone={r().state === "unreachable" ? "destructive" : r().state === "in_use" ? "live" : "success"} />
            <Text class="line-clamp-1 text-small text-foreground">{routeTitle(r())}</Text>
          </View>
        )}
      </Each>
      <View style={{ position: "absolute", left: HOST.x, top: HOST.y, width: HOST.d, height: HOST.d }} class="items-center justify-center rounded-full bg-contrast">
        <Icon src={macbookLine} class="h-6 w-6 tint-on-contrast" />
      </View>
      <Text style={{ position: "absolute", left: HOST.x - steps(10), top: HOST.y + HOST.d + steps(2), width: HOST.d + steps(20) }} class="line-clamp-1 text-center text-caption font-semibold text-foreground">
        {state()?.status?.host.name ?? ""}
      </Text>
      <Each of={agents()}>
        {(a, k) => (
          <View
            style={{ position: "absolute", left: AGENT.x, top: cy(k(), agents().length, AGENT.step) - AGENT.h / 2, width: AGENT.w, height: AGENT.h }}
            class="flex-row items-center gap-2 overflow-hidden rounded-lg border border-edge bg-surface px-2"
          >
            <Tile size={steps(4)}>
              <Brand name={a().brand} size={steps(6)} />
            </Tile>
            <Text class="line-clamp-1 text-small text-foreground">{a().name}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}

function verdict(): string {
  if (!serviceOn()) return t("ov.off");
  const p = problems();
  if (p.length === 0) return t("ov.all_set");
  if (p[0].code === "port_in_use") return t("ov.port_in_use", { port: p[0].port ?? 7600 });
  if (p[0].code === "tunnel_down" || p[0].code === "cloudflared_missing") return t("ov.tunnel_down");
  return t("ov.route_down", { route: p[0].label || routeAddress(p[0].url ?? "") });
}

/** Device Row (Window, 147:128): name 13/18, status line 11/14 with its dot; paired date, then a chevron or Revoke. */
function DeviceRow(props: { d: Device; last: boolean; onPress?: () => void; onRevoke?: () => void }) {
  return (
    <ListRow testID={`device-${props.d.id}`} label={props.d.name} onPress={props.onPress} last={props.last} icon={(h) => <DeviceIcon device={props.d} size={steps(7)} hover={h} />}>
      <View class="">
        <Text class="line-clamp-1 text-body text-foreground">{props.d.name}</Text>
        <View class="flex-row items-center gap-1">
          <Dot tone={props.d.online ? "success" : "idle"} />
          <Text class="text-caption text-text-secondary">{deviceLine(props.d)}</Text>
        </View>
      </View>
      <View class="flex-1" />
      <If when={props.onRevoke}>
        <Text class="text-caption text-text-tertiary">{t("dev.paired", { date: day(props.d.paired_at) })}</Text>
        <Button label={t("dev.revoke")} onPress={props.onRevoke!} testID={`revoke-${props.d.id}`} />
      </If>
      <If when={props.onPress}>
        <Chevron />
      </If>
    </ListRow>
  );
}

function Overview() {
  const st = () => state();
  const devices = () => st()?.devices ?? [];
  return (
    <Body>
      <View class="rounded-xl bg-fill-hover px-5 pb-5 pt-4">
        <Text testID="verdict" class="text-display font-semibold text-foreground">{verdict()}</Text>
        <View class="h-1" />
        <Text class="text-small text-text-secondary">
          {serviceOn() ? t("ov.subtitle", { host: st()?.status?.host.name ?? "", port: st()?.status?.port ?? 7600 }) : t("ov.subtitle_off", { host: st()?.status?.host.name ?? "" })}
        </Text>
        <View class="h-4" />
        <Diagram />
      </View>
      <Each of={problems()}>
        {(p) => (
          <View class="pt-2">
            <ProblemRow
              text={problemText(p())}
              action={p().code === "port_in_use" ? t("service.change_port") : t("common.check_again")}
              onAction={() => (p().code === "port_in_use" ? page.set("general") : void act(p().code === "route_down" ? "route_test" : "tunnel_check", { url: p().url, wait: 10 }))}
            />
          </View>
        )}
      </Each>
      <GroupHeader title={t("nav.routes")} />
      <Group>
        <RouteRows onOpen={() => page.set("routes")} />
      </Group>
      <If when={devices().length > 0}>
        <GroupHeader title={t("nav.devices")} />
        <Group>
          <Each of={devices()} key={(d) => d.id}>
            {(d, i) => <DeviceRow d={d()} last={i() === devices().length - 1} onPress={() => page.set("devices")} />}
          </Each>
        </Group>
      </If>
      <GroupHeader title={t("nav.agents")} />
      <Group>
        <AgentRows compact />
      </Group>
    </Body>
  );
}

// ---- devices (155:1603) ----

function Devices() {
  const revoke = async (d: Device) => {
    const r = await AlertDialog.show({
      title: t("dev.revoke_title", { name: d.name }),
      description: t("dev.revoke_body"),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "revoke", label: t("dev.revoke_button"), role: "destructive" },
      ],
    });
    if (r.action === "revoke") await act("revoke", { device: d.id });
  };
  const list = () => state()?.devices ?? [];
  return (
    <>
      <PageHeader title={t("nav.devices")} right={<Button label={t("menu.pair")} onPress={() => pairingSheet.set(true)} testID="pair" />} />
      <Body>
        <If
          when={list().length > 0}
          else={
            <View testID="devices-empty" class="items-center gap-3 pt-24">
              <Kubai name="tablet-smartphone" size={steps(12)} />
              <Text class="text-center text-body text-text-secondary">{t("dev.empty")}</Text>
              <Button label={t("menu.pair")} kind="prominent" onPress={() => pairingSheet.set(true)} />
            </View>
          }
        >
          <Group testID="device-list">
            <Each of={list()} key={(d) => d.id}>
              {(d, i) => <DeviceRow d={d()} last={i() === list().length - 1} onRevoke={() => void revoke(d())} />}
            </Each>
          </Group>
        </If>
      </Body>
    </>
  );
}

// ---- agents (156:2183) ----

/** Agent Row (148:558): a bordered 24 tile with the brand, name (and a note), status, one button. */
function AgentRow(props: {
  brand: "claude" | "codex";
  name: string;
  note?: string;
  line?: string;
  mono?: boolean;
  status: string;
  tone?: "attention" | "destructive";
  button?: any;
  last?: boolean;
}) {
  return (
    <ListRow last={props.last} label={props.name} icon={() => <AgentTile brand={props.brand} />}>
      <View class="flex-1">
        <View class="flex-row items-center gap-2">
          <Text class="text-body text-foreground">{props.name}</Text>
          <If when={props.note}>
            <Text class="text-caption text-text-tertiary">{props.note}</Text>
          </If>
        </View>
        <If when={props.line}>
          <Text class="text-caption text-text-secondary" style={props.mono ? MONO : undefined}>
            {props.line}
          </Text>
        </If>
      </View>
      <Text class={`text-body ${props.tone === "attention" ? "text-attention-text" : props.tone === "destructive" ? "text-destructive" : "text-text-secondary"}`}>{props.status}</Text>
      {props.button}
    </ListRow>
  );
}

function AgentRows(props: { compact?: boolean }) {
  const a = () => state()?.agents;
  const busy = signal(false);
  const error = signal<string | null>(null);
  const copied = signal(false);
  const install = async () => {
    busy.set(true);
    error.set(await act("install"));
    busy.set(false);
  };
  const ask = async (title: string, body: string, button: string, role: "default" | "destructive") =>
    (
      await AlertDialog.show({
        title,
        description: body,
        actions: [
          { id: "cancel", label: t("common.cancel"), role: "cancel" },
          { id: "ok", label: button, role },
        ],
      })
    ).action === "ok";
  const uninstall = async () => {
    if (await ask(t("ag.uninstall_title"), t("ag.uninstall_body"), t("ag.uninstall"), "destructive")) error.set(await act("uninstall_plugin"));
  };
  const connect = async () => {
    if (await ask(t("ag.reopen_title"), t("ag.reopen_body"), t("ag.reopen"), "default")) error.set(await act("codex_desktop"));
  };
  const copyCli = async () => {
    await Clipboard.writeText("codex --remote unix://");
    copied.set(true);
    setTimeout(() => copied.set(false), 1500);
  };
  const failed = () => !!error() && !a()?.claude.plugin;
  const claudeState = () => (busy() ? t("ag.installing") : failed() ? t("ag.failed") : a()?.claude.plugin ? t("ag.installed") : t("ag.not_installed"));
  const codexBusy = () => !!a()?.chatgpt.busy && !a()?.chatgpt.connected;
  const codexState = () => (!a()?.chatgpt.installed ? t("ag.chatgpt_missing") : a()?.chatgpt.connected ? t("ag.connected") : codexBusy() ? t("ag.cant_now") : t("ag.not_connected"));
  return (
    <>
      <AgentRow
        brand="claude"
        name="Claude Code"
        line={failed() && !props.compact ? (error() ?? undefined) : undefined}
        status={claudeState()}
        tone={failed() ? "destructive" : undefined}
        button={
          <If when={!props.compact}>
            <If when={a()?.claude.plugin} else={<Button label={failed() ? t("common.retry") : t("ag.install")} kind={failed() ? "bordered" : "prominent"} loading={busy()} onPress={() => void install()} testID="install-plugin" />}>
              <Button label={t("ag.uninstall")} onPress={() => void uninstall()} />
            </If>
          </If>
        }
      />
      <AgentRow
        brand="codex"
        name={t("ag.codex")}
        note={t("ag.chatgpt_app")}
        line={!props.compact && codexBusy() ? t("ag.busy") : undefined}
        status={codexState()}
        tone={codexBusy() ? "attention" : undefined}
        button={
          <If when={!props.compact && a()?.chatgpt.installed && !a()?.chatgpt.connected}>
            <Button label={t("ag.connect")} disabled={codexBusy()} onPress={() => void connect()} testID="connect-chatgpt" />
          </If>
        }
      />
      <AgentRow
        brand="codex"
        name="Codex CLI"
        line={props.compact ? undefined : "codex --remote unix://"}
        mono
        status={a()?.codex_cli ? t("ag.cli_ready") : t("ag.cli_missing")}
        button={
          <If when={!props.compact}>
            <Button label={copied() ? t("common.copied") : t("common.copy")} onPress={() => void copyCli()} />
          </If>
        }
        last
      />
    </>
  );
}

function Agents() {
  const s = () => state()?.sessions;
  return (
    <>
      <PageHeader title={t("nav.agents")} />
      <Body>
        <View class="h-6 flex-row items-center gap-1 px-1">
          <Dot tone="live" />
          <Text class="text-small text-text-secondary">{t("ag.running", { n: s()?.running ?? 0 })}</Text>
          <Text class="text-small text-text-secondary">·</Text>
          <Dot tone="attention" />
          <Text class={`text-small ${(s()?.waiting ?? 0) > 0 ? "text-attention-text" : "text-text-secondary"}`}>{t("ag.waiting", { n: s()?.waiting ?? 0 })}</Text>
        </View>
        <Group>
          <AgentRows />
        </Group>
      </Body>
    </>
  );
}

// ---- activity (157:2331) ----

type Entry = { ts: number; device: string; device_name: string; action: string; session: string; detail: string };
const ACTIONS = ["allowed", "denied", "answered", "sent", "stopped", "connected", "disconnected"] as const;
const ACTION_ICON: Record<string, any> = {
  allowed: allowedIcon,
  denied: deniedIcon,
  answered: answeredIcon,
  sent: sentIcon,
  stopped: stoppedIcon,
  connected: connectedIcon,
  disconnected: disconnectedIcon,
};

/** Activity Row (150:305): time, device, action, session, details at 48/112/116/102/rest; 36 tall. */
function Activity() {
  const entries = signal<Entry[]>([]);
  const device = signal("all");
  const action = signal("all");
  const load = async () => {
    try {
      const r = await request("activity", { device: device() === "all" ? undefined : device(), action: action() === "all" ? undefined : action() });
      entries.set(r.activity ?? []);
    } catch {
      entries.set([]);
    }
  };
  void load();
  const timer = setInterval(() => void load(), 5000);
  cleanup(() => clearInterval(timer));
  const dayOf = (e: Entry) => {
    const d = new Date(e.ts * 1000).toDateString();
    if (d === new Date().toDateString()) return t("act.today");
    if (d === new Date(Date.now() - 86400000).toDateString()) return t("act.yesterday");
    return day(e.ts);
  };
  const groups = () => {
    const out: { day: string; items: Entry[] }[] = [];
    for (const e of entries()) {
      const k = dayOf(e);
      if (out.at(-1)?.day !== k) out.push({ day: k, items: [] });
      out.at(-1)!.items.push(e);
    }
    return out;
  };
  const time = (e: Entry) => new Date(e.ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const head = "text-caption font-medium text-text-tertiary";
  const cell = "text-small text-foreground";
  return (
    <>
      <PageHeader title={t("nav.activity")} />
      <Body>
        <View class="flex-row items-center gap-2 pb-2">
          <Popup
            label={t("act.device")}
            value={device()}
            width={steps(25)}
            items={[{ value: "all", title: t("act.all_devices") }, ...(state()?.devices ?? []).map((d) => ({ value: d.id, title: d.name }))]}
            onChange={(v) => {
              device.set(v);
              void load();
            }}
          />
          <Popup
            label={t("act.action")}
            value={action()}
            width={steps(25)}
            items={[{ value: "all", title: t("act.all_actions") }, ...ACTIONS.map((a) => ({ value: a, title: t(`act.${a}`) }))]}
            onChange={(v) => {
              action.set(v);
              void load();
            }}
          />
          <View class="flex-1" />
          <Text class="text-caption text-text-tertiary">{t("act.kept")}</Text>
        </View>
        <If when={entries().length > 0} else={<Text testID="activity-empty" class="pt-24 text-center text-body text-text-secondary">{t("act.empty")}</Text>}>
          <View class="overflow-hidden rounded-xl border border-hairline bg-surface">
            <View class="h-7 flex-row items-center border-b border-hairline px-4">
              <Text class={`w-12 ${head}`}>{t("act.time")}</Text>
              <Text class={`w-28 ${head}`}>{t("act.device")}</Text>
              <Text class={`w-29 ${head}`}>{t("act.action")}</Text>
              <Text class={`w-26 ${head}`}>{t("act.session")}</Text>
              <Text class={`flex-1 ${head}`}>{t("act.details")}</Text>
            </View>
            <Each of={groups()}>
              {(g) => (
                <>
                  <View class="h-6 justify-center bg-fill-hover px-4">
                    <Text class="text-caption font-medium text-text-secondary">{g().day}</Text>
                  </View>
                  <Each of={g().items}>
                    {(e, i) => (
                      <View class="h-9 flex-row items-center px-4">
                        <Text class="w-12 text-small text-text-tertiary" style={MONO}>
                          {time(e())}
                        </Text>
                        <View class="w-28 flex-row items-center gap-1 overflow-hidden">
                          <Icon src={/ipad|tablet|平板/i.test(e().device_name) ? tabletLine : phoneLine} class="h-3 w-3 tint-text-secondary" />
                          <Text class={`line-clamp-1 flex-1 ${cell}`}>{e().device_name}</Text>
                        </View>
                        <View class="w-29 flex-row items-center gap-1">
                          <Icon src={ACTION_ICON[e().action] ?? allowedIcon} class="h-4 w-4 tint-text-secondary" />
                          <Text class={cell}>{t(`act.${e().action}` as "act.allowed")}</Text>
                        </View>
                        <Text class={`line-clamp-1 w-26 pr-2 ${cell}`}>{e().session || "—"}</Text>
                        <Text class="line-clamp-1 flex-1 text-small text-text-secondary" style={MONO}>
                          {(e().action === "connected" ? routeName(e().detail) : e().detail) || "—"}
                        </Text>
                        <If when={i() < g().items.length - 1}>
                          <View class="absolute bottom-0 left-4 right-0 h-px bg-hairline" />
                        </If>
                      </View>
                    )}
                  </Each>
                </>
              )}
            </Each>
          </View>
        </If>
      </Body>
    </>
  );
}

// ---- general (157:2508) ----

export const language = signal<string>("system");
export async function loadLanguage() {
  language.set((await Storage.getItem("language")) ?? "system");
  setLocale(language() === "system" ? null : language());
}
export const showInMenuBar = signal(true);
export async function loadMenuBar() {
  showInMenuBar.set((await Storage.getItem("menubar")) !== "0");
}

function General() {
  const atLogin = signal(false);
  void Application.launchAtLogin().then(atLogin.set, () => {});
  const port = signal(String(state()?.status?.port ?? 7600));
  const portError = signal<string | null>(null);
  const savePort = async () => {
    const n = Number(port());
    if (n === state()?.status?.port) return;
    portError.set(await act("port_set", { port: n }));
  };
  const confirm = async (title: string, body: string, button: string) =>
    (
      await AlertDialog.show({
        title,
        description: body,
        actions: [
          { id: "cancel", label: t("common.cancel"), role: "cancel" },
          { id: "ok", label: button, role: "destructive" },
        ],
      })
    ).action === "ok";
  const reset = async () => {
    if (await confirm(t("gen.reset_title"), t("gen.reset_help"), t("gen.reset_button"))) await act("reset_credentials");
  };
  const uninstall = async () => {
    if (!(await confirm(t("gen.uninstall_title"), t("gen.uninstall_body"), t("gen.uninstall_button").replace("…", "")))) return;
    await act("uninstall_all");
    await Application.setLaunchAtLogin(false).catch(() => {});
    Application.quit();
  };
  return (
    <>
      <PageHeader title={t("nav.general")} />
      <Body>
        <View class="gap-4">
        <Group>
          <FormRow
            label={t("gen.login")}
            right={<Toggle on={atLogin()} label={t("gen.login")} onChange={(on) => void Application.setLaunchAtLogin(on).then(() => Application.launchAtLogin().then(atLogin.set))} testID="login" />}
          />
          <FormRow
            label={t("gen.menubar")}
            description={t("gen.menubar_help")}
            right={
              <Toggle
                on={showInMenuBar()}
                label={t("gen.menubar")}
                onChange={(on) => {
                  showInMenuBar.set(on);
                  void Storage.setItem("menubar", on ? "1" : "0");
                }}
                testID="menubar"
              />
            }
            last
          />
        </Group>
        <Group>
          <FormRow
            label={t("gen.port")}
            description={portError() ?? t("gen.port_help")}
            right={
              <Input
                testID="port"
                value={port()}
                onChange={({ value }) => port.set(value.replace(/\D/g, ""))}
                onSubmit={() => void savePort()}
                onBlur={() => void savePort()}
                keyboardType="number-pad"
                class="h-6 w-18 rounded-lg border border-edge bg-surface px-2 text-right text-body text-foreground"
              />
            }
          />
          <FormRow
            label={t("gen.language")}
            right={
              <Popup
                label={t("gen.language")}
                value={language()}
                items={[
                  { value: "system", title: t("gen.lang_system") },
                  { value: "zh", title: "简体中文" },
                  { value: "en", title: "English" },
                ]}
                onChange={(v) => {
                  language.set(v);
                  void Storage.setItem("language", v);
                  setLocale(v === "system" ? null : v);
                }}
                testID="language"
              />
            }
            last
          />
        </Group>
        <Group>
          <FormRow label={t("gen.credentials")} description={t("gen.reset_help")} right={<Button label={t("gen.reset")} onPress={() => void reset()} testID="reset" />} />
          <FormRow label={t("gen.uninstall")} description={t("gen.uninstall_help")} right={<Button label={t("gen.uninstall_button")} kind="destructive" onPress={() => void uninstall()} testID="uninstall" />} last />
        </Group>
        </View>
      </Body>
    </>
  );
}

// ---- first run (157:2654) ----

/** A step: a 22 marker at 14,10; the title (13/18) and detail (11/14) at 48; its content below while current. */
function Step(props: { n: number; title: string; detail?: string; done: boolean; current: boolean; children?: any; last?: boolean }) {
  return (
    <View class="flex-row gap-3 px-4 py-3">
      <View class={`h-6 w-6 items-center justify-center rounded-full ${props.done ? "bg-control" : props.current ? "border-2 border-control" : "border-2 border-edge"}`}>
        <If when={props.done} else={<Text class={`text-small font-medium ${props.current ? "text-control" : "text-text-tertiary"}`}>{props.n}</Text>}>
          <Image src={checkIcon} class="h-4 w-4 tint-white" />
        </If>
      </View>
      <View class="flex-1">
        <Text class={` text-body ${props.done || props.current ? "font-medium text-foreground" : "text-text-tertiary"}`}>{props.title}</Text>
        <If when={props.detail}>
          <Text class="text-caption text-text-secondary">{props.detail}</Text>
        </If>
        <If when={props.current && props.children}>
          <View class="gap-3 pt-3">{props.children}</View>
        </If>
      </View>
      <If when={!props.last}>
        <View class="absolute bottom-0 left-12 right-0 h-px bg-hairline" />
      </If>
    </View>
  );
}

function FirstRun() {
  const agentsSeen = signal(false);
  const routesSeen = signal(false);
  const st = () => state();
  const done = [
    () => serviceOn(),
    () => agentsSeen() || !!st()?.agents.claude.plugin || !!st()?.agents.chatgpt.connected,
    () => routesSeen(),
    () => (st()?.status?.paired ?? 0) > 0,
  ];
  const current = () => done.findIndex((d) => !d());
  const left = () => done.filter((d) => !d()).length;
  const lanOnly = () => (st()?.routes ?? []).filter((r) => !r.off).every((r) => r.type === "lan");
  const Inset = (p: { children: any }) => <View class="overflow-hidden rounded-lg border border-hairline bg-surface">{p.children}</View>;
  return (
    <>
      <PageHeader title={t("setup.title")} />
      <Body>
        <View class="gap-1 px-1 pb-2 pt-1">
          <Text testID="setup-left" class="text-display font-semibold text-foreground">{left() > 0 ? t("setup.left", { n: left() }) : t("setup.done_title")}</Text>
          <Text class="text-small text-text-secondary">{t("setup.step_of", { n: Math.min(4, (current() < 0 ? 3 : current()) + 1), total: 4 })}</Text>
        </View>
        <Group>
          <Step n={1} title={t("setup.s1")} detail={serviceOn() ? t("service.running", { port: st()?.status?.port ?? 7600 }) : undefined} done={done[0]()} current={current() === 0}>
            <Button label={t("service.start")} kind="prominent" onPress={() => void act("service_set", { on: true })} />
          </Step>
          <Step n={2} title={t("setup.s2")} detail={t("setup.s2_detail")} done={done[1]()} current={current() === 1}>
            <Inset>
              <AgentRows />
            </Inset>
            <View class="flex-row gap-2">
              <Button label={t("common.continue")} kind="prominent" onPress={() => agentsSeen.set(true)} testID="setup-continue" />
              <Button label={t("setup.skip")} onPress={() => agentsSeen.set(true)} />
            </View>
          </Step>
          <Step n={3} title={t("setup.s3")} done={done[2]()} current={current() === 2}>
            <Inset>
              <RouteRows />
            </Inset>
            <If when={lanOnly()}>
              <Text class="text-caption text-text-secondary">{t("setup.lan_only")}</Text>
            </If>
            <View class="flex-row">
              <Button label={t("common.continue")} kind="prominent" onPress={() => routesSeen.set(true)} testID="setup-continue" />
            </View>
          </Step>
          <Step n={4} title={t("setup.s4")} done={done[3]()} current={current() === 3} last>
            <View class="items-center">
              <PairPanel onDone={() => void finishSetup()} embedded />
            </View>
          </Step>
        </Group>
        <View class="flex-row px-1 pt-2">
          <Link label={left() > 0 ? t("setup.later") : t("common.done")} onPress={() => void finishSetup()} testID="setup-later" />
        </View>
      </Body>
    </>
  );
}

// ---- the window ----

export function Settings() {
  return (
    <View testID="settings" class="flex-1 flex-row bg-surface">
      <Sidebar />
      <View class="flex-1 pl-px">
        <View class="absolute left-0 right-0 top-0 h-13" desktop={{ windowDrag: true }} />
        <If when={page() === "overview"}>
          <If when={setupDone()} else={<FirstRun />}>
            <PageHeader title={t("nav.overview")} />
            <Overview />
          </If>
        </If>
        <If when={page() === "devices"}>
          <Devices />
        </If>
        <If when={page() === "routes"}>
          <RoutesPage />
        </If>
        <If when={page() === "agents"}>
          <Agents />
        </If>
        <If when={page() === "activity"}>
          <Activity />
        </If>
        <If when={page() === "general"}>
          <General />
        </If>
      </View>
      <SheetDim />
      <SheetWindow id="pair-sheet" open={pairingSheet()} onClose={() => pairingSheet.set(false)} width={steps(90)}>
        {() => <PairPanel onDone={() => pairingSheet.set(false)} />}
      </SheetWindow>
    </View>
  );
}
