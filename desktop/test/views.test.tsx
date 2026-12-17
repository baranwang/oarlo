import { expect, open, test } from "nsh/test";

const base = () => ({
  running: true,
  status: {
    version: "0.1.0", devices: 1, codex: true, sessions: 2, waiting: 1, listening: true, service: true, port: 7600,
    problems: [] as any[], host: { id: "h", name: "MacBook Pro", kind: "mac" }, paired: 2,
  },
  devices: [
    { id: "d1", name: "Baran's iPhone", online: true, paired_at: 1765000000, last_seen: 1765000000, route: "Local network", since: 1765000000 },
    { id: "d2", name: "Baran's iPad", online: false, paired_at: 1764000000, last_seen: 1764000000, route: null, since: null },
  ],
  routes: [
    { type: "lan", url: "ws://192.168.1.20:7600", label: null, off: false, state: "in_use" },
    { type: "tunnel", url: "wss://oarlo.example.com", label: "Cloudflare", off: false, state: "available", managed: true },
  ] as any[],
  tailscale_installed: false,
  sessions: { sessions: 3, running: 3, waiting: 1 },
  pairing: null as any,
  agents: { claude: { plugin: true, cli: true }, chatgpt: { installed: true, running: true, connected: false, busy: true }, codex_cli: true },
  cli: "/x/oarlo",
});

function fake(state: any, calls: { op: string; body: any }[]) {
  return {
    "oarlo-desktop": {
      "Bridge.start": async () => "started",
      "Bridge.setDockIcon": async () => {},
      // The app draws its controls headless (no AppKit here).
      "Bridge.nativeControls": false,
      "Bridge.request": async (op: string, body: string) => {
        const b = JSON.parse(body);
        if (op !== "state") calls.push({ op, body: b });
        if (op === "service_set") state.status.service = b.on;
        if (op === "revoke") state.devices = state.devices.filter((d: any) => d.id !== b.device);
        if (op === "route_set") state.routes = state.routes.map((r: any) => (r.url === b.url ? { ...r, off: b.off, state: b.off ? "off" : "available" } : r));
        if (op === "activity") return JSON.stringify({ activity: [{ ts: Math.floor(Date.now() / 1000), device: "d1", device_name: "Baran's iPhone", action: "allowed", session: "Fix the login bug", detail: "Bash · npm test" }] });
        if (op === "state" && b.pairing)
          return JSON.stringify({ ...state, pairing: { code: "482913", expires_in: 581, link: "oarlo://pair?h=h&c=482913", qr: ["1101", "0110", "1011", "0101"], included: [{ type: "lan", url: "ws://192.168.1.20:7600", label: null }], left_out: [] } });
        return JSON.stringify(op === "state" ? state : { ok: true });
      },
    },
    "nsh/desktop": { "Application.launchAtLogin": async () => false },
  };
}

const opts = (state: any, calls: any[]) => ({ platform: "macos" as const, width: 1200, height: 700, locale: "en-US", storage: { setupDone: "1" }, modules: fake(state, calls) });

test("the popover: host, service, online devices, menu", async () => {
  const calls: any[] = [];
  const app = await open("./views.tsx", opts(base(), calls));
  await app.waitFor("text:Oarlo service running · Port 7600");
  expect(app.shows("text:· Local network")).toBe(true);
  expect(app.shows("text:Pair device…")).toBe(true);
  expect(app.shows("text:⌘Q")).toBe(true);
});

test("a problem shows in the popover and the overview, and routes get a badge", async () => {
  const s = base();
  s.status.problems = [{ code: "tunnel_down", url: "wss://oarlo.example.com", label: "Cloudflare" }];
  s.routes[1].state = "unreachable";
  const app = await open("./views.tsx", opts(s, []));
  await app.waitFor("id:problem");
  expect(app.shows("text:The tunnel isn't responding. Check that cloudflared is running.")).toBe(true);
  expect(app.shows("text:The tunnel is down. Everything else works.")).toBe(true);
  expect(app.shows("id:nav-routes >> text:1")).toBe(true);
});

test("turning the service off shows Start", async () => {
  const calls: any[] = [];
  const app = await open("./views.tsx", opts(base(), calls));
  await app.waitFor("role:switch[Oarlo service]");
  await app.press("role:switch[Oarlo service]");
  await app.waitFor("text:The Oarlo service is off. Devices can't reach this host.");
  expect(calls).toContainEqual({ op: "service_set", body: { on: false } });
  await app.press("id:start");
  await app.waitFor("text:Oarlo service running · Port 7600");
});

test("devices: revoke asks first", async () => {
  const calls: any[] = [];
  const app = await open("./views.tsx", opts(base(), calls));
  app.onDialog((d) => (d.title?.startsWith("Revoke") ? "Revoke" : null));
  await app.press("id:nav-devices");
  await app.waitFor("id:device-list");
  expect(app.shows("text:/Offline · last seen/")).toBe(true);
  await app.press("id:revoke-d2");
  await app.waitFor("text:Baran's iPad", { state: "gone" });
  expect(app.dialogs()[0]).toMatchObject({ title: "Revoke Baran's iPad?" });
});

test("routes: one list in trying order, moved across kinds; a switch turns a route off", async () => {
  const calls: any[] = [];
  const app = await open("./views.tsx", opts(base(), calls));
  await app.press("id:nav-routes");
  await app.waitFor("id:routes");
  // No provider is singled out.
  expect(app.shows("text:Tailscale")).toBe(false);
  // The tunnel up past the local network: one order, whatever the kind.
  await app.rightClick("id:route-wss://oarlo.example.com");
  await app.chooseMenuItem("Move up");
  expect(calls).toContainEqual({ op: "route_order", body: { urls: ["wss://oarlo.example.com", "ws://192.168.1.20:7600"] } });
  await app.press("role:switch[Tunnel]");
  await app.waitFor("text:Off");
  expect(calls).toContainEqual({ op: "route_set", body: { url: "wss://oarlo.example.com", off: true } });
});

test("routes: with only the local network, one note shows the two ways to be reached from anywhere", async () => {
  const s = base();
  s.routes = s.routes.filter((r: any) => r.type === "lan");
  const app = await open("./views.tsx", opts(s, []));
  await app.press("id:nav-routes");
  await app.waitFor("id:routes-away");
  await app.press("id:add-private");
  await app.waitFor("id:private-panel");
});

test("routes: a public address must be https", async () => {
  const calls: any[] = [];
  const app = await open("./views.tsx", opts(base(), calls));
  await app.press("id:nav-routes");
  await app.waitFor("id:route-list");
  await app.press("id:add-route");
  // A system menu of the two kinds one adds: its items are the menu's, not views.
  expect(app.menu()?.map((m) => m.label)).toEqual(["Private network…", "Public address…"]);
  await app.chooseMenuItem("Public address…");
  await app.waitFor("id:public-panel");
  await app.press("id:tunnel-have");
  await app.type("id:tunnel-url", "https://oarlo.example.com");
  await app.press("id:tunnel-add");
  expect(calls).toContainEqual({ op: "route_add", body: { url: "wss://oarlo.example.com", kind: "public" } });
});

test("pairing panel: code, countdown, routes", async () => {
  const app = await open("./views.tsx", opts(base(), []));
  await app.press("id:nav-devices");
  await app.press("id:pair");
  await app.waitFor("id:pair-panel");
  await app.waitFor("text:482 913");
  expect(app.shows("text:/Expires in 9:/")).toBe(true);
  expect(app.shows("text:The code includes 1 routes: Local network")).toBe(true);
});

test("activity and agents", async () => {
  const app = await open("./views.tsx", opts(base(), []));
  await app.press("id:nav-activity");
  await app.waitFor("text:Fix the login bug");
  expect(app.shows("text:Bash · npm test")).toBe(true);
  await app.press("id:nav-agents");
  await app.waitFor("text:Can't connect right now");
  expect(app.shows("text:A Codex session ran in the last 5 minutes. Try again when it's idle.")).toBe(true);
});

test("first run: the guide replaces the overview", async () => {
  const s = base();
  s.status.paired = 0;
  s.devices = [];
  s.agents.claude.plugin = false;
  s.agents.chatgpt.connected = false;
  const app = await open("./views.tsx", { ...opts(s, []), storage: {} });
  await app.waitFor("id:setup-left");
  expect(app.shows("text:3 steps left to reach this host from your phone")).toBe(true);
  await app.press("id:setup-continue");
  await app.waitFor("text:2 steps left to reach this host from your phone");
});

test("routes: a private network found by itself opens its details", async () => {
  const s = base();
  s.routes.splice(1, 0, { type: "private", url: "ws://100.82.14.7:7600", label: "Tailscale", source: "Surge", off: false, state: "available" });
  const app = await open("./views.tsx", opts(s, []));
  await app.press("id:nav-routes");
  expect(app.shows("text:/via Surge/")).toBe(true);
  await app.press("id:route-ws://100.82.14.7:7600");
  await app.waitFor("id:route-detail");
  expect(app.shows("text:100.82.14.7:7600")).toBe(true);
});

test("routes: a private network added by hand names its network (Surge Ponte: name.sgponte)", async () => {
  const calls: any[] = [];
  const app = await open("./views.tsx", opts(base(), calls));
  await app.press("id:nav-routes");
  await app.press("id:add-route");
  await app.chooseMenuItem("Private network…");
  await app.waitFor("id:private-panel");
  expect(app.enabled("id:route-add")).toBe(false);
  await app.press("id:private-network");
  await app.chooseMenuItem("Surge Ponte");
  await app.type("id:route-address", "My-Mac");
  await app.waitFor("text:/my-mac\\.sgponte:7600/");
  await app.press("id:route-add");
  expect(calls).toContainEqual({ op: "route_add", body: { url: "ws://my-mac.sgponte:7600", kind: "private", network: "Surge Ponte" } });
});

test("routes: a route added by hand can be edited, from its details", async () => {
  const s = base();
  s.routes.splice(1, 0, { type: "private", url: "ws://10.147.17.3:7600", label: "ZeroTier", manual: true, off: false, state: "available" });
  const calls: any[] = [];
  const app = await open("./views.tsx", opts(s, calls));
  await app.press("id:nav-routes");
  await app.press("id:route-ws://10.147.17.3:7600");
  await app.waitFor("id:route-detail");
  await app.press("id:detail-edit");
  await app.waitFor("id:private-panel");
  await app.clear("id:route-address");
  await app.type("id:route-address", "10.147.17.9");
  await app.press("id:route-add");
  expect(calls).toContainEqual({ op: "route_edit", body: { url: "ws://10.147.17.3:7600", new_url: "ws://10.147.17.9:7600", kind: "private", network: "ZeroTier" } });
});
