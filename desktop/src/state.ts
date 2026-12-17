// What the menu bar and the window show, refreshed from the bridge every two seconds,
// and the actions they take. The bridge runs in this app (ext/oarlo-desktop) or as an
// `oarlo daemon` started outside it.
import { signal, Storage } from "nsh";
import { Bridge } from "oarlo-desktop";

export type RouteType = "lan" | "private" | "tunnel" | "public";
export type Route = {
  type: RouteType;
  url: string;
  label: string | null;
  source?: string | null;
  manual?: boolean;
  managed?: boolean;
  off: boolean;
  state: "in_use" | "available" | "unreachable" | "off";
  reason?: string;
};
export type Device = { id: string; name: string; online: boolean; paired_at: number; last_seen: number; route: string | null; since: number | null };
export type Problem = { code: "port_in_use" | "tunnel_down" | "cloudflared_missing" | "route_down"; port?: number; url?: string; label?: string | null };
export type Status = {
  version: string;
  devices: number;
  codex: boolean;
  sessions: number;
  waiting: number;
  listening: boolean;
  service: boolean;
  port: number;
  problems: Problem[];
  host: { id: string; name: string; kind: string };
  paired: number;
};
export type Pairing = {
  code: string;
  expires_in: number;
  link: string;
  qr: string[];
  included: { type: RouteType; url: string; label: string | null }[];
  left_out: { type: RouteType; url: string; label: string | null }[];
};
export type Agents = {
  claude: { plugin: boolean; cli: boolean };
  chatgpt: { installed: boolean; running: boolean; connected: boolean; busy: boolean };
  codex_cli: boolean;
};
export type State = {
  running: boolean;
  status: Status | null;
  devices: Device[];
  routes: Route[];
  tailscale_installed: boolean;
  sessions: { sessions: number; running: number; waiting: number } | null;
  pairing: Pairing | null;
  agents: Agents;
  cli: string | null;
};

export const state = signal<State | null>(null);
/** "external" when an `oarlo daemon` started outside the app is the one running. */
export const mode = signal<"starting" | "started" | "external" | "failed">("starting");
export const startError = signal<string | null>(null);
/** The pairing panel is open: only then is a pairing code kept open. */
export const pairingOpen = signal(false);
/** The first-run guide was finished or put off ("Set up later"). */
export const setupDone = signal(true);

export async function request(op: string, body: Record<string, unknown> = {}): Promise<any> {
  return JSON.parse(await Bridge.request(op, JSON.stringify(body)));
}

export async function refresh() {
  try {
    state.set(await request("state", { pairing: pairingOpen() }));
  } catch {
    // The bridge is starting or gone: the UI shows the service as off.
  }
}

export async function start() {
  setupDone.set((await Storage.getItem("setupDone")) === "1");
  try {
    mode.set((await Bridge.start()) as "started" | "external");
    startError.set(null);
  } catch (e) {
    mode.set("failed");
    startError.set(String((e as Error)?.message ?? e));
  }
  await refresh();
}

export async function finishSetup() {
  setupDone.set(true);
  await Storage.setItem("setupDone", "1");
}

/** Runs an action, refreshes, and resolves its error (null when it worked). */
export async function act(op: string, body: Record<string, unknown> = {}): Promise<string | null> {
  try {
    await request(op, body);
    return null;
  } catch (e) {
    return String((e as Error)?.message ?? e);
  } finally {
    await refresh();
  }
}

export const serviceOn = () => !!state()?.running && state()?.status?.service !== false;
export const problems = () => (serviceOn() ? (state()?.status?.problems ?? []) : []);
export const onlineDevices = () => (state()?.devices ?? []).filter((d) => d.online);
/** The Tailscale route, when this host is on a Tailscale network. */
export const tailscaleRoute = () => (state()?.routes ?? []).find((r) => r.label === "Tailscale");

/** Steps of the first-run guide still open: agents connected, routes checked, a device paired. */
export function setupLeft(): number {
  const s = state();
  if (!s) return 4;
  let n = 0;
  if (!serviceOn()) n++;
  if (!s.agents.claude.plugin && !s.agents.chatgpt.connected) n++;
  if (!setupDone()) n++;
  if ((s.status?.paired ?? 0) === 0) n++;
  return n;
}
