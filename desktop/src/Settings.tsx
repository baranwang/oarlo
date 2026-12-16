// The settings window, 820×560: a sidebar of pages and the page. docs/design/desktop.md §5;
// Figma Desktop "窗口". Routes live in Routes.tsx.
import type { CanvasRenderingContext2D } from "nsh";
import { Canvas, cleanup, Clipboard, colorScheme, Scroll, signal, Storage, Text, View } from "nsh";
import { AlertDialog, Dialog, Input, Select } from "nsh/base";
import { Application } from "nsh/desktop";
import { setLocale, t } from "nsh/i18n";
import { act, finishSetup, problems, request, serviceOn, setupDone, state, type Device } from "./state";
import { Brand, Button, day, deviceLine, DeviceIcon, Dot, Group, GroupTitle, HostIcon, Kubai, Link, PageHeader, ProblemRow, problemText, Row, routeAddress, routeName, routeTitle, Toggle } from "./ui";
import { page, pairingSheet, type PageName } from "./windows";
import { PairPanel } from "./PairPanel";
import { RoutesPage, RouteRows } from "./Routes";
import type { KubaiName } from "./icons";

const NAV: { id: PageName; icon: KubaiName; gap?: boolean }[] = [
  { id: "overview", icon: "layout-dashboard" },
  { id: "devices", icon: "tablet-smartphone" },
  { id: "routes", icon: "route" },
  { id: "agents", icon: "bot" },
  { id: "activity", icon: "history", gap: true },
  { id: "general", icon: "settings" },
];

const routeProblems = () => problems().filter((p) => p.code !== "port_in_use").length;

function Sidebar() {
  const st = () => state();
  return (
    <View class="m-2 mr-0 w-[200px] gap-0.5 rounded-[10px] border border-hairline bg-fill-hover px-2 pb-2 pt-11">
      <View class="flex-row items-center gap-2.5 px-2 pb-3 pt-1">
        <HostIcon kind={st()?.status?.host.kind} size={30} />
        <View class="flex-1">
          <Text class="line-clamp-1 text-[13px] font-semibold text-foreground">{st()?.status?.host.name ?? "Oarlo"}</Text>
          <View class="flex-row items-center gap-1">
            <Dot tone={serviceOn() ? "success" : "idle"} />
            <Text class="text-[11px] text-text-secondary">{serviceOn() ? t("service.running_short") : t("service.off")}</Text>
          </View>
        </View>
      </View>
      <Each of={NAV}>
        {(n) => (
          <View class={n().gap ? "mt-3" : ""}>
            <View
              role="button"
              testID={`nav-${n().id}`}
              accessibilityLabel={t(`nav.${n().id}`)}
              onPress={() => page.set(n().id)}
              class={`h-7 flex-row items-center gap-2 rounded-[6px] px-2 ${page() === n().id ? "bg-fill-selected" : "hover:bg-fill-hover"}`}
            >
              <Kubai name={n().icon} size={18} />
              <Text class="flex-1 text-[13px] text-foreground">{t(`nav.${n().id}`)}</Text>
              <If when={n().id === "routes" && routeProblems() > 0}>
                <View class="h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1">
                  <Text class="text-[10px] font-semibold text-white">{routeProblems()}</Text>
                </View>
              </If>
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}

// ---- overview ----

/** Line colors for the diagram (Canvas draws with values, not classes): the live, idle and destructive tokens. */
const ink = () =>
  colorScheme() === "dark"
    ? { live: "#2b7fff", idle: "rgba(245,245,245,0.3)", bad: "#ff6467" }
    : { live: "#2b7fff", idle: "rgba(24,24,27,0.3)", bad: "#e7000b" };

/** Devices — routes — this host — agents, as in the Figma overview: the route in use solid, usable ones dashed, broken ones red. */
function Diagram() {
  const W = 520;
  const H = 120;
  const devices = () => (state()?.devices ?? []).slice(0, 3);
  const routes = () => (state()?.routes ?? []).filter((r) => !r.off).slice(0, 3);
  const agents = () => {
    const a = state()?.agents;
    const out: { name: string; brand: "claude" | "codex" }[] = [];
    if (a?.claude.plugin || a?.claude.cli) out.push({ name: "Claude Code", brand: "claude" });
    if (a?.chatgpt.installed) out.push({ name: "Codex", brand: "codex" });
    if (a?.codex_cli) out.push({ name: "Codex CLI", brand: "codex" });
    return out.slice(0, 3);
  };
  const y = (i: number, n: number) => H / 2 + (i - (n - 1) / 2) * 40;
  const host = { cx: 300, cy: H / 2 - 8, r: 26 };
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
        curve(112, y(i, devices().length), 150, y(j, rs.length), used ? c.live : c.idle, !used);
      });
    });
    rs.forEach((r, j) => {
      const tone = r.state === "unreachable" ? c.bad : r.state === "in_use" ? c.live : c.idle;
      curve(250, y(j, rs.length), host.cx - host.r, host.cy, tone, r.state !== "in_use");
    });
    agents().forEach((_, k) => curve(host.cx + host.r, host.cy, 380, y(k, agents().length), c.idle, false));
  };
  return (
    <View testID="diagram" style={{ width: W, height: H }} class="self-center">
      <Canvas draw={draw} style={{ position: "absolute", left: 0, top: 0, width: W, height: H }} />
      <Each of={devices()} key={(d) => d.id}>
        {(d, i) => (
          <View style={{ position: "absolute", left: 0, top: y(i(), devices().length) - 16, width: 112, height: 32 }} class="flex-row items-center gap-1.5 rounded-[6px] border border-hairline bg-surface px-2">
            <DeviceIcon device={d()} size={14} />
            <View class="flex-1">
              <Text class="line-clamp-1 text-[11px] text-foreground">{d().name}</Text>
              <View class="flex-row items-center gap-1">
                <Dot tone={d().online ? "success" : "idle"} />
                <Text class="text-[9px] text-text-tertiary">{d().online ? t("dev.state_online") : t("dev.state_offline")}</Text>
              </View>
            </View>
          </View>
        )}
      </Each>
      <Each of={routes()} key={(r) => r.url}>
        {(r, j) => (
          <View
            style={{ position: "absolute", left: 150, top: y(j(), routes().length) - 12, width: 100, height: 24 }}
            class={`flex-row items-center gap-1.5 rounded-[6px] border px-2 ${r().state === "unreachable" ? "border-destructive bg-destructive-surface" : r().state === "in_use" ? "border-live bg-surface" : "border-hairline bg-surface"}`}
          >
            <Dot tone={r().state === "unreachable" ? "destructive" : r().state === "in_use" ? "live" : "success"} />
            <Text class="line-clamp-1 text-[11px] text-foreground">{routeTitle(r())}</Text>
          </View>
        )}
      </Each>
      <View style={{ position: "absolute", left: host.cx - host.r, top: host.cy - host.r, width: host.r * 2, height: host.r * 2 }} class="items-center justify-center rounded-full bg-foreground">
        <Kubai name="laptop" size={26} />
      </View>
      <Text style={{ position: "absolute", left: host.cx - 60, top: host.cy + host.r + 4, width: 120 }} class="text-center text-[11px] font-semibold text-foreground">
        {state()?.status?.host.name ?? ""}
      </Text>
      <Each of={agents()}>
        {(a, k) => (
          <View style={{ position: "absolute", left: 380, top: y(k(), agents().length) - 13, width: 112, height: 26 }} class="flex-row items-center gap-1.5 rounded-[6px] border border-hairline bg-surface px-2">
            <Brand name={a().brand} size={16} />
            <Text class="line-clamp-1 text-[11px] text-foreground">{a().name}</Text>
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

function DeviceRows(props: { devices: Device[]; onPress?: () => void }) {
  return (
    <Each of={props.devices} key={(d) => d.id}>
      {(d, i) => <Row title={d().name} detail={deviceLine(d())} icon={<DeviceIcon device={d()} />} chevron={!!props.onPress} onPress={props.onPress} last={i() === props.devices.length - 1} />}
    </Each>
  );
}

function Overview() {
  const st = () => state();
  return (
    <Scroll class="flex-1" contentClass="gap-1 px-5 pb-6">
      <View class="gap-1 rounded-[12px] bg-fill-hover p-5">
        <Text testID="verdict" class="text-[20px] font-semibold text-foreground">{verdict()}</Text>
        <Text class="pb-3 text-[11px] text-text-secondary">
          {serviceOn() ? t("ov.subtitle", { host: st()?.status?.host.name ?? "", port: st()?.status?.port ?? 7600 }) : t("ov.subtitle_off", { host: st()?.status?.host.name ?? "" })}
        </Text>
        <Diagram />
      </View>
      <Each of={problems()}>
        {(p) => (
          <View class="pt-3">
            <ProblemRow
              text={problemText(p())}
              action={p().code === "port_in_use" ? t("service.change_port") : t("common.check_again")}
              onAction={() => (p().code === "port_in_use" ? page.set("general") : void act(p().code === "route_down" ? "route_test" : "tunnel_check", { url: p().url, wait: 10 }))}
            />
          </View>
        )}
      </Each>
      <GroupTitle title={t("nav.routes")} />
      <Group>
        <RouteRows compact onOpen={() => page.set("routes")} />
      </Group>
      <If when={(st()?.devices ?? []).length > 0}>
        <GroupTitle title={t("nav.devices")} />
        <Group>
          <DeviceRows devices={st()?.devices ?? []} onPress={() => page.set("devices")} />
        </Group>
      </If>
      <GroupTitle title={t("nav.agents")} />
      <Group>
        <AgentRows compact />
      </Group>
    </Scroll>
  );
}

// ---- devices ----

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
      <Scroll class="flex-1" contentClass="px-5 pb-6">
        <If
          when={list().length > 0}
          else={
            <View testID="devices-empty" class="items-center gap-3 pt-24">
              <Kubai name="tablet-smartphone" size={48} />
              <Text class="text-center text-[13px] text-text-secondary">{t("dev.empty")}</Text>
              <Button label={t("menu.pair")} primary onPress={() => pairingSheet.set(true)} />
            </View>
          }
        >
          <Group testID="device-list">
            <Each of={list()} key={(d) => d.id}>
              {(d, i) => (
                <Row
                  title={d().name}
                  detail={deviceLine(d())}
                  icon={<DeviceIcon device={d()} />}
                  right={
                    <View class="flex-row items-center gap-3">
                      <Text class="text-[11px] text-text-tertiary">{t("dev.paired", { date: day(d().paired_at) })}</Text>
                      <Button label={t("dev.revoke")} onPress={() => void revoke(d())} testID={`revoke-${d().id}`} />
                    </View>
                  }
                  last={i() === list().length - 1}
                />
              )}
            </Each>
          </Group>
        </If>
      </Scroll>
    </>
  );
}

// ---- agents ----

function AgentRows(props: { compact?: boolean }) {
  const a = () => state()?.agents;
  const busy = signal(false);
  const error = signal<string | null>(null);
  const install = async () => {
    busy.set(true);
    error.set(await act("install"));
    busy.set(false);
  };
  const uninstall = async () => {
    const r = await AlertDialog.show({
      title: t("ag.uninstall_title"),
      description: t("ag.uninstall_body"),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "ok", label: t("ag.uninstall"), role: "destructive" },
      ],
    });
    if (r.action === "ok") error.set(await act("uninstall_plugin"));
  };
  const connect = async () => {
    const r = await AlertDialog.show({
      title: t("ag.reopen_title"),
      description: t("ag.reopen_body"),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "ok", label: t("ag.reopen"), role: "default" },
      ],
    });
    if (r.action === "ok") error.set(await act("codex_desktop"));
  };
  const claudeState = () => (busy() ? t("ag.installing") : error() && !a()?.claude.plugin ? t("ag.failed") : a()?.claude.plugin ? t("ag.installed") : t("ag.not_installed"));
  const codexState = () =>
    !a()?.chatgpt.installed ? t("ag.chatgpt_missing") : a()?.chatgpt.connected ? t("ag.connected") : a()?.chatgpt.busy ? t("ag.cant_now") : t("ag.not_connected");
  const copied = signal(false);
  const copyCli = async () => {
    await Clipboard.writeText("codex --remote unix://");
    copied.set(true);
    setTimeout(() => copied.set(false), 1500);
  };
  return (
    <>
      <Row
        title="Claude Code"
        icon={<Brand name="claude" size={20} />}
        detail={error() && !props.compact ? error()! : undefined}
        right={
          <View class="flex-row items-center gap-3">
            <Text class={`text-[12px] ${error() && !a()?.claude.plugin ? "text-destructive" : "text-text-secondary"}`}>{claudeState()}</Text>
            <If when={!props.compact}>
              <If when={a()?.claude.plugin} else={<Button label={error() ? t("common.retry") : t("ag.install")} primary={!error()} loading={busy()} onPress={() => void install()} testID="install-plugin" />}>
                <Button label={t("ag.uninstall")} onPress={() => void uninstall()} />
              </If>
            </If>
          </View>
        }
      />
      <Row
        title={t("ag.codex")}
        note={t("ag.chatgpt_app")}
        icon={<Brand name="codex" size={20} />}
        detail={!props.compact && a()?.chatgpt.busy && !a()?.chatgpt.connected ? t("ag.busy") : undefined}
        right={
          <View class="flex-row items-center gap-3">
            <Text class={`text-[12px] ${a()?.chatgpt.busy && !a()?.chatgpt.connected ? "text-attention-text" : "text-text-secondary"}`}>{codexState()}</Text>
            <If when={!props.compact && a()?.chatgpt.installed && !a()?.chatgpt.connected}>
              <Button label={t("ag.connect")} disabled={a()?.chatgpt.busy} onPress={() => void connect()} testID="connect-chatgpt" />
            </If>
          </View>
        }
      />
      <Row
        title="Codex CLI"
        icon={<Brand name="codex" size={20} />}
        detail={props.compact ? undefined : "codex --remote unix://"}
        right={
          <View class="flex-row items-center gap-3">
            <Text class="text-[12px] text-text-secondary">{a()?.codex_cli ? t("ag.cli_ready") : t("ag.cli_missing")}</Text>
            <If when={!props.compact}>
              <Button label={copied() ? t("common.copied") : t("common.copy")} onPress={() => void copyCli()} />
            </If>
          </View>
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
      <Scroll class="flex-1" contentClass="gap-2 px-5 pb-6">
        <View class="flex-row items-center gap-1.5 px-1">
          <Dot tone="live" />
          <Text class="text-[12px] text-text-secondary">{t("ag.summary", { running: s()?.running ?? 0, waiting: s()?.waiting ?? 0 })}</Text>
        </View>
        <Group>
          <AgentRows />
        </Group>
      </Scroll>
    </>
  );
}

// ---- activity ----

type Entry = { ts: number; device: string; device_name: string; action: string; session: string; detail: string };

function Activity() {
  const entries = signal<Entry[]>([]);
  const device = signal<string | null>(null);
  const action = signal<string | null>(null);
  const load = async () => {
    try {
      const r = await request("activity", { device: device() ?? undefined, action: action() ?? undefined });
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
  const actions = ["allowed", "denied", "answered", "sent", "stopped", "connected", "disconnected"];
  return (
    <View class="flex-1">
      <PageHeader title={t("nav.activity")} />
      <View class="flex-row items-center gap-2 px-5 pb-2">
        <Select
          value={device() ?? "all"}
          items={[{ value: "all", title: t("act.all_devices") }, ...(state()?.devices ?? []).map((d) => ({ value: d.id, title: d.name }))]}
          onChange={({ value }) => {
            device.set(value === "all" ? null : value);
            void load();
          }}
          accessibilityLabel={t("act.device")}
        />
        <Select
          value={action() ?? "all"}
          items={[{ value: "all", title: t("act.all_actions") }, ...actions.map((a) => ({ value: a, title: t(`act.${a}` as "act.allowed") }))]}
          onChange={({ value }) => {
            action.set(value === "all" ? null : value);
            void load();
          }}
          accessibilityLabel={t("act.action")}
        />
        <View class="flex-1" />
        <Text class="text-[11px] text-text-tertiary">{t("act.kept")}</Text>
      </View>
      <Scroll class="flex-1" contentClass="px-5 pb-6">
        <If when={entries().length > 0} else={<Text testID="activity-empty" class="pt-24 text-center text-[13px] text-text-secondary">{t("act.empty")}</Text>}>
          <View class="overflow-hidden rounded-[10px] border border-hairline">
            <View class="h-7 flex-row items-center gap-3 border-b border-hairline px-3">
              <Text class="w-12 text-[11px] text-text-tertiary">{t("act.time")}</Text>
              <Text class="w-28 text-[11px] text-text-tertiary">{t("act.device")}</Text>
              <Text class="w-20 text-[11px] text-text-tertiary">{t("act.action")}</Text>
              <Text class="w-28 text-[11px] text-text-tertiary">{t("act.session")}</Text>
              <Text class="flex-1 text-[11px] text-text-tertiary">{t("act.details")}</Text>
            </View>
            <Each of={groups()}>
              {(g) => (
                <>
                  <View class="h-6 justify-center bg-fill-hover px-3">
                    <Text class="text-[11px] text-text-secondary">{g().day}</Text>
                  </View>
                  <Each of={g().items}>
                    {(e) => (
                      <View class="h-8 flex-row items-center gap-3 border-b border-hairline px-3">
                        <Text class="w-12 font-mono text-[11px] text-text-tertiary">{time(e())}</Text>
                        <Text class="line-clamp-1 w-28 text-[12px] text-foreground">{e().device_name}</Text>
                        <Text class="w-20 text-[12px] text-foreground">{t(`act.${e().action}` as "act.allowed")}</Text>
                        <Text class="line-clamp-1 w-28 text-[12px] text-foreground">{e().session || "—"}</Text>
                        <Text class="line-clamp-1 flex-1 font-mono text-[11px] text-text-secondary">{(e().action === "connected" ? routeName(e().detail) : e().detail) || "—"}</Text>
                      </View>
                    )}
                  </Each>
                </>
              )}
            </Each>
          </View>
        </If>
      </Scroll>
    </View>
  );
}

// ---- general ----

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
  const reset = async () => {
    const r = await AlertDialog.show({
      title: t("gen.reset_title"),
      description: t("gen.reset_help"),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "ok", label: t("gen.reset_button"), role: "destructive" },
      ],
    });
    if (r.action === "ok") await act("reset_credentials");
  };
  const uninstall = async () => {
    const r = await AlertDialog.show({
      title: t("gen.uninstall_title"),
      description: t("gen.uninstall_body"),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "ok", label: t("gen.uninstall_button").replace("…", ""), role: "destructive" },
      ],
    });
    if (r.action !== "ok") return;
    await act("uninstall_all");
    await Application.setLaunchAtLogin(false).catch(() => {});
    Application.quit();
  };
  return (
    <>
      <PageHeader title={t("nav.general")} />
      <Scroll class="flex-1" contentClass="gap-3 px-5 pb-6">
        <Group>
          <Row
            title={t("gen.login")}
            right={<Toggle on={atLogin()} label={t("gen.login")} onChange={(on) => void Application.setLaunchAtLogin(on).then(() => Application.launchAtLogin().then(atLogin.set))} testID="login" />}
          />
          <Row
            title={t("gen.menubar")}
            detail={t("gen.menubar_help")}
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
          <Row
            title={t("gen.port")}
            detail={portError() ?? t("gen.port_help")}
            right={
              <Input
                testID="port"
                value={port()}
                onChange={({ value }) => port.set(value.replace(/\D/g, ""))}
                onSubmit={() => void savePort()}
                onBlur={() => void savePort()}
                keyboardType="number-pad"
                class="w-20 rounded-[6px] border border-hairline bg-surface px-2 py-0.5 text-right font-mono text-[13px] text-foreground"
              />
            }
          />
          <Row
            title={t("gen.language")}
            right={
              <Select
                value={language()}
                items={[
                  { value: "system", title: t("gen.lang_system") },
                  { value: "zh", title: "简体中文" },
                  { value: "en", title: "English" },
                ]}
                onChange={({ value }) => {
                  language.set(value ?? "system");
                  void Storage.setItem("language", language());
                  setLocale(language() === "system" ? null : language());
                }}
                accessibilityLabel={t("gen.language")}
              />
            }
            last
          />
        </Group>
        <Group>
          <Row title={t("gen.credentials")} detail={t("gen.reset_help")} right={<Button label={t("gen.reset")} onPress={() => void reset()} testID="reset" />} />
          <Row title={t("gen.uninstall")} detail={t("gen.uninstall_help")} right={<Button label={t("gen.uninstall_button")} danger onPress={() => void uninstall()} testID="uninstall" />} last />
        </Group>
      </Scroll>
    </>
  );
}

// ---- first run ----

function Step(props: { n: number; title: string; detail?: string; done: boolean; current: boolean; children?: any; last?: boolean }) {
  return (
    <View class="gap-2 px-3 py-3">
      <View class="flex-row items-center gap-3">
        <View class={`h-5 w-5 items-center justify-center rounded-full ${props.done ? "bg-control" : props.current ? "border border-control" : "border border-hairline"}`}>
          <Text class={`text-[11px] ${props.done ? "text-white" : props.current ? "text-control" : "text-text-tertiary"}`}>{props.done ? "✓" : props.n}</Text>
        </View>
        <View class="flex-1">
          <Text class={`text-[13px] ${props.done || props.current ? "font-medium text-foreground" : "text-text-tertiary"}`}>{props.title}</Text>
          <If when={props.detail}>
            <Text class="text-[11px] text-text-secondary">{props.detail}</Text>
          </If>
        </View>
      </View>
      <If when={props.current && props.children}>
        <View class="gap-2 pl-8">{props.children}</View>
      </If>
      <If when={!props.last}>
        <View class="absolute bottom-0 left-11 right-0 h-px bg-hairline" />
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
  return (
    <>
      <PageHeader title={t("setup.title")} />
      <Scroll class="flex-1" contentClass="gap-1 px-5 pb-6">
        <Text testID="setup-left" class="px-1 text-[20px] font-semibold text-foreground">{left() > 0 ? t("setup.left", { n: left() }) : t("setup.done_title")}</Text>
        <Text class="px-1 pb-3 text-[11px] text-text-secondary">{t("setup.step_of", { n: Math.min(4, (current() < 0 ? 3 : current()) + 1), total: 4 })}</Text>
        <Group>
          <Step n={1} title={t("setup.s1")} detail={serviceOn() ? t("service.running", { port: st()?.status?.port ?? 7600 }) : undefined} done={done[0]()} current={current() === 0}>
            <Button label={t("service.start")} primary onPress={() => void act("service_set", { on: true })} />
          </Step>
          <Step n={2} title={t("setup.s2")} detail={t("setup.s2_detail")} done={done[1]()} current={current() === 1}>
            <View class="overflow-hidden rounded-[8px] border border-hairline bg-surface">
              <AgentRows />
            </View>
            <View class="flex-row gap-2">
              <Button label={t("common.continue")} primary onPress={() => agentsSeen.set(true)} testID="setup-continue" />
              <Button label={t("setup.skip")} onPress={() => agentsSeen.set(true)} />
            </View>
          </Step>
          <Step n={3} title={t("setup.s3")} done={done[2]()} current={current() === 2}>
            <View class="overflow-hidden rounded-[8px] border border-hairline bg-surface">
              <RouteRows compact />
            </View>
            <If when={lanOnly()}>
              <Text class="text-[11px] text-text-secondary">{t("setup.lan_only")}</Text>
            </If>
            <View class="flex-row">
              <Button label={t("common.continue")} primary onPress={() => routesSeen.set(true)} testID="setup-continue" />
            </View>
          </Step>
          <Step n={4} title={t("setup.s4")} done={done[3]()} current={current() === 3} last>
            <View class="items-center rounded-[8px] border border-hairline bg-surface">
              <PairPanel onDone={() => void finishSetup()} />
            </View>
          </Step>
        </Group>
        <View class="flex-row px-1 pt-3">
          <Link label={left() > 0 ? t("setup.later") : t("common.done")} onPress={() => void finishSetup()} testID="setup-later" />
        </View>
      </Scroll>
    </>
  );
}

// ---- the window ----

export function Settings() {
  return (
    <View testID="settings" class="flex-1 flex-row bg-surface">
      <Sidebar />
      <View class="flex-1 pt-2">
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
      <Dialog open={pairingSheet()} onOpenChange={({ open }) => !open && pairingSheet.set(false)} class="rounded-[12px] bg-popup shadow-lg">
        <If when={pairingSheet()}>
          <PairPanel onDone={() => pairingSheet.set(false)} />
        </If>
      </Dialog>
    </View>
  );
}

