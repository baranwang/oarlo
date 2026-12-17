// The hosts this device is paired with, a connection to each, and what they report:
// sessions, their messages, and the requests waiting on the user.
// Terms: docs/design/glossary.md. Protocol: bridge/src/server.rs.
import { createHmac, randomBytes } from "crypto";
import { signal, Storage } from "nsh";

export type Agent = "claude" | "codex";
export type Status = "idle" | "working" | "waiting";
export type RouteType = "lan" | "private" | "tunnel" | "public";
/** `manual`: added on this device (an address typed when pairing); `off`: not tried. */
export type Route = { type: RouteType; url: string; label?: string | null; off?: boolean; manual?: boolean };
export type HostInfo = {
  id: string;
  name: string;
  kind: string;
  system?: string;
  version?: string;
  agents?: string[];
  routes: Route[];
};
/** A paired host as this device keeps it; `alias` is a name given on this device. */
export type Host = HostInfo & { token: string; paired_at: number; alias?: string };
export type Failure = "unreachable" | "identity" | "revoked";
export type Link = {
  status: "connecting" | "online" | "offline";
  route?: string;
  error?: Failure;
  /** When it was last online, in ms. */
  seen?: number;
};
export type Session = {
  session_id: string;
  agent: Agent;
  title: string;
  cwd: string;
  status: Status;
  pending: number;
  can_send: boolean;
  can_stop: boolean;
  updated: number;
  ended?: number;
};
export type Item = { role: "user" | "assistant" | "tool"; text?: string; name?: string; summary?: string; uuid?: string; origin?: string };
export type Question = { question: string; header?: string; multiSelect?: boolean; options?: { label: string; description?: string }[] };
export type Request = {
  id: number;
  session_id: string;
  kind: "permission" | "question" | "plan";
  tool_name: string;
  tool_input: Record<string, any>;
  created: number;
};
export type Answer = { allow: true } | { deny: string | null } | { answers: Record<string, string> };
/** A host's request, with the host it came from. */
export type HostRequest = Request & { host: string };

export const device = signal<{ id: string; name: string } | null>(null);
export const hosts = signal<Host[]>([]);
export const loaded = signal(false);
export const links = signal<Record<string, Link>>({});
export const sessions = signal<Record<string, Record<string, Session>>>({});
export const requests = signal<Record<string, Record<number, Request>>>({});
/** Chat items per `chatKey`, oldest first; only for chats that were opened. */
export const chats = signal<Record<string, Item[]>>({});
/** Requests answered on the host, per chat, for the "Answered on the host" note. */
export const answeredOnHost = signal<Record<string, Request["kind"]>>({});
/** Results of "Test connection", per route URL. */
export const routeTests = signal<Record<string, { ok: boolean; at: number }>>({});
/** A short message over the app ("Updated routes for MacBook Pro"). */
export const toast = signal<string | null>(null);
/** A request that came in from a host while the user looks elsewhere. */
export const banner = signal<HostRequest | null>(null);

export const chatKey = (host: string, sid: string) => `${host}/${sid}`;
export const hostName = (h: Pick<Host, "name" | "alias">) => h.alias || h.name;
export const hostById = (id: string) => hosts().find((h) => h.id === id);

const hex = (n: number) => randomBytes(n).toString("hex");
const hmac = (key: string, text: string) => createHmac("sha256", key).update(text).digest("hex");

// ---- storage ----

async function save() {
  await Storage.setItem("hosts", JSON.stringify(hosts()));
}

export async function load(defaultName: string) {
  const d = await Storage.getItem("device");
  if (d) device.set(JSON.parse(d));
  else {
    device.set({ id: hex(16), name: defaultName });
    await Storage.setItem("device", JSON.stringify(device()));
  }
  const saved = await Storage.getItem("hosts");
  hosts.set(saved ? JSON.parse(saved) : []);
  loaded.set(true);
  for (const h of hosts()) void connectHost(h.id);
}

export async function renameDevice(name: string) {
  device.set({ ...device()!, name: name.trim() || device()!.name });
  await Storage.setItem("device", JSON.stringify(device()));
  // Hosts learn the name when the device authenticates.
  for (const h of hosts()) void connectHost(h.id);
}

function updateHost(id: string, f: (h: Host) => Host) {
  hosts.update((all) => all.map((h) => (h.id === id ? f(h) : h)));
  void save();
}

export const renameHost = (id: string, alias: string) => updateHost(id, (h) => ({ ...h, alias: alias.trim() || undefined }));

export function moveHost(id: string, by: number) {
  const all = [...hosts()];
  const i = all.findIndex((h) => h.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= all.length) return;
  [all[i], all[j]] = [all[j], all[i]];
  hosts.set(all);
  void save();
}

/** A route's kind, by what the phone needs to reach the host: the same network, the same network tool, or nothing. */
export type RouteKind = "lan" | "private" | "public";
export const ROUTE_KINDS: RouteKind[] = ["lan", "private", "public"];
export const routeKind = (r: Pick<Route, "type">): RouteKind => (r.type === "lan" ? "lan" : r.type === "private" ? "private" : "public");

/** Moves a route past its neighbor of the same kind: kinds are tried in a fixed order (usable). */
export function moveRoute(id: string, url: string, by: number) {
  updateHost(id, (h) => {
    const r = h.routes.find((x) => x.url === url);
    if (!r) return h;
    const same = h.routes.filter((x) => routeKind(x) === routeKind(r));
    const i = same.indexOf(r);
    const j = i + by;
    if (j < 0 || j >= same.length) return h;
    [same[i], same[j]] = [same[j], same[i]];
    return { ...h, routes: ROUTE_KINDS.flatMap((k) => (k === routeKind(r) ? same : h.routes.filter((x) => routeKind(x) === k))) };
  });
}

export function setRouteOff(id: string, url: string, off: boolean) {
  updateHost(id, (h) => ({ ...h, routes: h.routes.map((r) => (r.url === url ? { ...r, off } : r)) }));
  const l = links()[id];
  if (off && l?.route === url) void connectHost(id);
}

export async function removeHost(id: string) {
  stopHost(id);
  hosts.update((all) => all.filter((h) => h.id !== id));
  for (const s of [links, sessions, requests] as const) s.update(({ [id]: _, ...rest }: any) => rest);
  await save();
}

/**
 * The host's routes as it now reports them, in this device's order and with its
 * routes turned off kept off; routes added on this device stay.
 */
export function mergeRoutes(mine: Route[], theirs: Route[]): Route[] {
  const byUrl = new Map(theirs.map((r) => [r.url, r]));
  const kept = mine.filter((r) => r.manual || byUrl.has(r.url)).map((r) => ({ ...r, ...byUrl.get(r.url), off: r.off, manual: r.manual }));
  const known = new Set(kept.map((r) => r.url));
  return [...kept, ...theirs.filter((r) => !known.has(r.url))];
}

function learn(id: string, info: HostInfo) {
  updateHost(id, (h) => ({ ...h, ...info, routes: mergeRoutes(h.routes, info.routes ?? []) }));
}

// ---- connections ----

type Conn = { socket: WebSocket | null; gen: number; retry?: ReturnType<typeof setTimeout>; wait: number; rid: number; replies: Map<number, (m: any) => void> };
const conns = new Map<string, Conn>();
const conn = (id: string) => {
  let c = conns.get(id);
  if (!c) conns.set(id, (c = { socket: null, gen: 0, wait: 2000, rid: 1, replies: new Map() }));
  return c;
};

function setLink(id: string, l: Partial<Link>) {
  links.update((all) => ({ ...all, [id]: { ...all[id], ...l } as Link }));
}

function stopHost(id: string) {
  const c = conn(id);
  c.gen++;
  clearTimeout(c.retry);
  const s = c.socket;
  c.socket = null;
  s?.close();
  for (const reply of c.replies.values()) reply({ error: "disconnected" });
  c.replies.clear();
}

/** The routes to try, nearest kind first (the local network, private networks, public addresses), in the user's order within a kind. */
const usable = (h: Host) => ROUTE_KINDS.flatMap((k) => h.routes.filter((r) => !r.off && routeKind(r) === k));

/** Tries each route in turn, keeping the first that authenticates; retries later if none does. */
export async function connectHost(id: string) {
  stopHost(id);
  const c = conn(id);
  const gen = c.gen;
  setLink(id, { status: "connecting", error: undefined });
  for (const r of usable(hostById(id)!)) {
    const result = await tryRoute(id, r.url, gen);
    if (gen !== c.gen || !hostById(id)) return;
    if (result === "online") return;
    if (result !== "fail") {
      // The wrong host, or this device is no longer accepted: stop, and say so.
      setLink(id, { status: "offline", error: result, route: undefined });
      return;
    }
  }
  setLink(id, { status: "offline", error: "unreachable", route: undefined });
  c.retry = setTimeout(() => void connectHost(id), c.wait);
  c.wait = Math.min(c.wait * 2, 30000);
}

export const retryAll = () => hosts().forEach((h) => links()[h.id]?.status !== "online" && void connectHost(h.id));

/** Opens one route and authenticates; resolves how that went. */
function tryRoute(id: string, url: string, gen: number): Promise<"online" | "fail" | "identity" | "revoked"> {
  const c = conn(id);
  return new Promise((resolve) => {
    let s: WebSocket;
    try {
      s = new WebSocket(url);
    } catch {
      return resolve("fail");
    }
    let state: "hello" | "auth" | "online" | "done" = "hello";
    const mine = hex(16);
    const finish = (r: "fail" | "identity" | "revoked") => {
      if (state === "done" || state === "online") return;
      state = "done";
      clearTimeout(timer);
      try {
        s.close();
      } catch {}
      resolve(r);
    };
    const timer = setTimeout(() => finish("fail"), 6000);
    s.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      const host = hostById(id);
      if (!host || gen !== c.gen) return finish("fail");
      if (state === "hello") {
        if (m.type !== "hello") return finish("fail");
        if (m.host?.id !== host.id) return finish("identity");
        state = "auth";
        s.send(JSON.stringify({ op: "auth", device: device()!.id, name: device()!.name, nonce: mine, proof: hmac(host.token, `oarlo-device:${m.nonce}`) }));
      } else if (state === "auth") {
        if (m.type === "error") return finish(m.code === "revoked" || m.code === "denied" ? "revoked" : "fail");
        if (m.type !== "authed") return;
        // The host proves it holds this device's credential too.
        if (m.proof !== hmac(host.token, `oarlo-host:${mine}`)) return finish("identity");
        state = "online";
        clearTimeout(timer);
        c.socket = s;
        c.wait = 2000;
        sessions.update((all) => ({ ...all, [id]: {} }));
        requests.update((all) => ({ ...all, [id]: {} }));
        if (m.host) learn(id, m.host);
        setLink(id, { status: "online", route: url, error: undefined, seen: Date.now() });
        // The snapshot follows at once; requests after it are new.
        quietUntil[id] = Date.now() + 1500;
        resolve("online");
      } else handle(id, m);
    };
    s.onclose = () => {
      if (state !== "online") return finish("fail");
      if (c.socket !== s) return;
      c.socket = null;
      for (const reply of c.replies.values()) reply({ error: "disconnected" });
      c.replies.clear();
      setLink(id, { status: "offline", seen: Date.now() });
      c.retry = setTimeout(() => void connectHost(id), 2000);
    };
    s.onerror = () => finish("fail");
  });
}

const quietUntil: Record<string, number> = {};

function handle(id: string, m: any) {
  const c = conn(id);
  if (m.rid !== undefined && m.rid !== null) {
    c.replies.get(m.rid)?.(m);
    c.replies.delete(m.rid);
    return;
  }
  const inHost = <T>(sig: typeof sessions | typeof requests, f: (all: Record<string, T>) => Record<string, T>) =>
    (sig as any).update((all: any) => ({ ...all, [id]: f(all[id] ?? {}) }));
  switch (m.type) {
    case "session":
      inHost<Session>(sessions, (all) => ({ ...all, [m.session.session_id]: m.session }));
      break;
    case "session_end":
      // Kept, marked ended, so an open chat keeps its title.
      inHost<Session>(sessions, (all) => (all[m.session_id] ? { ...all, [m.session_id]: { ...all[m.session_id], ended: Date.now(), status: "idle" } } : all));
      break;
    case "message": {
      const key = chatKey(id, m.session_id);
      chats.update((all) => (all[key] ? { ...all, [key]: merge(all[key], [m.item]) } : all));
      break;
    }
    case "pending":
      inHost<Request>(requests, (all) => ({ ...all, [m.request.id]: m.request }));
      if (Date.now() > (quietUntil[id] ?? 0)) banner.set({ ...m.request, host: id });
      break;
    case "resolved": {
      const r = requests()[id]?.[m.id];
      inHost<Request>(requests, ({ [m.id]: _, ...rest }) => rest);
      if (r && m.by === "desktop") answeredOnHost.update((all) => ({ ...all, [chatKey(id, r.session_id)]: r.kind }));
      if (banner()?.host === id && banner()?.id === m.id) banner.set(null);
      break;
    }
    case "host":
      learn(id, m.host);
      break;
    case "error":
      if (m.code === "revoked") {
        stopHost(id);
        setLink(id, { status: "offline", error: "revoked", route: undefined });
      }
      break;
  }
}

/** Sends a request to a host; resolves its reply or rejects with its error. */
export function call(id: string, op: string, args: Record<string, unknown> = {}): Promise<any> {
  return new Promise((resolve, reject) => {
    const c = conn(id);
    if (!c.socket || links()[id]?.status !== "online") return reject(new Error("offline"));
    const rid = c.rid++;
    const timer = setTimeout(() => {
      c.replies.delete(rid);
      reject(new Error("timeout"));
    }, 15000);
    c.replies.set(rid, (reply) => {
      clearTimeout(timer);
      if (reply.error) reject(new Error(reply.error));
      else resolve(reply);
    });
    c.socket.send(JSON.stringify({ rid, op, ...args }));
  });
}

const keyOf = (i: Item) => `${i.uuid ?? ""}|${i.role}|${i.text ?? i.summary ?? ""}`;

/** Joins two runs of items, dropping repeats (an event can also be in a history read). */
export function merge(a: Item[], b: Item[]): Item[] {
  const seen = new Set(a.map(keyOf));
  return [...a, ...b.filter((i) => !seen.has(keyOf(i)))];
}

export async function openChat(host: string, sid: string) {
  const key = chatKey(host, sid);
  const r = await call(host, "history", { session: sid, limit: 100 });
  chats.update((all) => ({ ...all, [key]: merge(r.items, all[key] ?? []) }));
  answeredOnHost.update(({ [key]: _, ...rest }) => rest);
}

export const send = (host: string, sid: string, text: string) => call(host, "send", { session: sid, text });
export const stop = (host: string, sid: string) => call(host, "stop", { session: sid });
export const answer = (host: string, id: number, a: Answer) => call(host, "answer", { id, answer: a });

/** Every host's open requests, oldest first. */
export function allRequests(): HostRequest[] {
  const out: HostRequest[] = [];
  for (const h of hosts()) for (const r of Object.values(requests()[h.id] ?? {})) out.push({ ...r, host: h.id });
  return out.sort((a, b) => a.created - b.created || a.id - b.id);
}

/** Tests a route without keeping it: does it answer as this host? */
export function testRoute(id: string, url: string): Promise<boolean> {
  return new Promise((resolve) => {
    let s: WebSocket;
    try {
      s = new WebSocket(url);
    } catch {
      return resolve(false);
    }
    const done = (ok: boolean) => {
      clearTimeout(timer);
      try {
        s.close();
      } catch {}
      routeTests.update((all) => ({ ...all, [url]: { ok, at: Date.now() } }));
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), 6000);
    s.onmessage = (e) => done(JSON.parse(String(e.data)).host?.id === id);
    s.onerror = () => done(false);
  });
}

// ---- adding a host ----

/** What a pairing link or a typed address gives: routes to try and a code. */
export type Invite = { id?: string; name?: string; kind?: string; code: string; routes: Route[] };
export type PairError = Failure | "bad_code" | "insecure" | "bad_address";
/** A route's check before pairing (docs/design/mobile.md §2.1). */
export type Check = "checking" | "ok" | "fail" | "identity";

const PRIVATE_V4 = [/^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^127\./];
const TAILSCALE = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;
const LOCAL_NAMES = /(^[^.]+$)|\.(local|lan|home\.arpa|internal)$/i;

/** The kind of route an address is, as the host would classify it. */
export function classify(url: string): RouteType {
  const host = url.replace(/^\w+:\/\//, "").split(/[/:?]/)[0];
  if (TAILSCALE.test(host) || /\.ts\.net$/i.test(host)) return "private";
  if (PRIVATE_V4.some((r) => r.test(host)) || LOCAL_NAMES.test(host)) return "lan";
  if (url.startsWith("wss://")) return /^[\d.]+$/.test(host) ? "public" : "tunnel";
  return "public";
}

/** The provider a route's address shows, when it shows one. */
export function providerOf(url: string): string | null {
  const host = url.replace(/^\w+:\/\//, "").split(/[/:?]/)[0];
  return TAILSCALE.test(host) || /\.ts\.net$/i.test(host) ? "Tailscale" : null;
}

const routeOf = (url: string, manual?: boolean): Route => ({ type: classify(url), url, label: providerOf(url), ...(manual ? { manual } : {}) });

/** `oarlo://pair?h=<id>&n=<name>&k=<kind>&c=<code>&r=<route>…`, as `oarlo pair` shows it. */
export function parseLink(text: string): Invite | null {
  const s = text.trim();
  if (!s.startsWith("oarlo://pair?")) return null;
  const q = new URLSearchParams(s.slice(s.indexOf("?") + 1));
  const code = q.get("c");
  const routes = q.getAll("r").filter((u) => /^wss?:\/\//.test(u));
  if (!code || routes.length === 0) return null;
  return { id: q.get("h") ?? undefined, name: q.get("n") ?? undefined, kind: q.get("k") ?? undefined, code, routes: routes.map((u) => routeOf(u)) };
}

/**
 * A typed address (`host:port`, an IP, or an `https://` address) and pairing code.
 * Unencrypted addresses must be on the local or a private network.
 */
export function parseManual(address: string, code: string): Invite | PairError {
  let a = address.trim().replace(/\/+$/, "");
  if (!a || /\s/.test(a)) return "bad_address";
  if (/^https:\/\//i.test(a)) a = "wss://" + a.slice(8);
  else if (/^http:\/\//i.test(a)) a = "ws://" + a.slice(7);
  else if (!/^wss?:\/\//i.test(a)) a = "ws://" + a;
  const hostPort = a.replace(/^wss?:\/\//, "").split("/")[0];
  if (!hostPort) return "bad_address";
  if (a.startsWith("ws://") && !/:\d+$/.test(hostPort)) a = a.replace(hostPort, `${hostPort}:7600`);
  const type = classify(a);
  if (a.startsWith("ws://") && (type === "public" || type === "tunnel")) return "insecure";
  if (!/^\d{6}$/.test(code.trim())) return "bad_code";
  return { code: code.trim(), routes: [routeOf(a, true)] };
}

export const pairing = signal<{
  invite: Invite;
  stage: "confirm" | "connecting" | "error";
  checks: Record<string, Check>;
  error?: PairError;
  /** The user left to turn on Tailscale or Surge: check again when the app comes back. */
  away?: boolean;
} | null>(null);

/** Starts adding a host; a host already paired only gets its routes updated. Returns its name when it was. */
export function startPairing(invite: Invite): string | null {
  const known = invite.id ? hostById(invite.id) : undefined;
  if (known) {
    updateHost(known.id, (h) => ({ ...h, routes: mergeRoutes(h.routes, invite.routes) }));
    if (links()[known.id]?.status !== "online") void connectHost(known.id);
    pairing.set(null);
    return hostName(known);
  }
  pairing.set({ invite, stage: "confirm", checks: {} });
  void checkRoutes();
  return null;
}

/** Opens a route and waits for the host's hello: is this the host, and can it be reached? */
export function probe(url: string, id?: string): Promise<Exclude<Check, "checking">> {
  return new Promise((resolve) => {
    let s: WebSocket;
    try {
      s = new WebSocket(url);
    } catch {
      return resolve("fail");
    }
    let done = false;
    const finish = (r: Exclude<Check, "checking">) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        s.close();
      } catch {}
      resolve(r);
    };
    const timer = setTimeout(() => finish("fail"), 5000);
    s.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      finish(m.type !== "hello" ? "fail" : id && m.host?.id !== id ? "identity" : "ok");
    };
    s.onerror = () => finish("fail");
    s.onclose = () => finish("fail");
  });
}

/** Checks every route of the invite at once (the confirm page's checklist). */
export async function checkRoutes() {
  const p = pairing();
  if (!p) return;
  const all = Object.fromEntries(p.invite.routes.map((r) => [r.url, "checking" as Check]));
  pairing.set({ ...p, stage: "confirm", checks: all, away: false, error: undefined });
  await Promise.all(
    p.invite.routes.map(async (r) => {
      const res = await probe(r.url, p.invite.id);
      pairing.update((q) => (q && q.invite === p.invite ? { ...q, checks: { ...q.checks, [r.url]: res } } : q));
    }),
  );
}

export const checking = () => Object.values(pairing()?.checks ?? {}).some((c) => c === "checking");
export const reachable = () => (pairing()?.invite.routes ?? []).filter((r) => pairing()?.checks[r.url] === "ok");

/** Pairs over the first route that answered; resolves the new host's id. */
export async function confirmPairing(): Promise<string | null> {
  const p = pairing();
  if (!p) return null;
  if (Object.values(p.checks).includes("identity")) {
    pairing.set({ ...p, stage: "error", error: "identity" });
    return null;
  }
  const order = [...reachable(), ...p.invite.routes.filter((r) => p.checks[r.url] !== "ok")];
  let last: PairError = "unreachable";
  for (const r of order) {
    pairing.set({ ...p, stage: "connecting" });
    const res = await pairOver(r.url, p.invite);
    if (typeof res !== "string") {
      const host: Host = { ...res.host, token: res.token, paired_at: Date.now(), routes: mergeRoutes(p.invite.routes, res.host.routes ?? []) };
      hosts.update((all) => [...all.filter((h) => h.id !== host.id), host]);
      await save();
      pairing.set(null);
      void connectHost(host.id);
      return host.id;
    }
    last = res;
    if (res !== "unreachable") break;
  }
  pairing.set({ ...p, stage: "error", error: last });
  return null;
}

function pairOver(url: string, invite: Invite): Promise<{ token: string; host: HostInfo } | PairError> {
  return new Promise((resolve) => {
    let s: WebSocket;
    try {
      s = new WebSocket(url);
    } catch {
      return resolve("unreachable");
    }
    let done = false;
    const finish = (r: { token: string; host: HostInfo } | PairError) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        s.close();
      } catch {}
      resolve(r);
    };
    const timer = setTimeout(() => finish("unreachable"), 8000);
    s.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.type === "hello") {
        if (invite.id && m.host?.id !== invite.id) return finish("identity");
        s.send(JSON.stringify({ rid: 1, op: "pair", code: invite.code, device: device() }));
      } else if (m.rid === 1) {
        if (m.token && m.host) finish({ token: m.token, host: m.host });
        else finish(m.code === "bad_code" ? "bad_code" : "unreachable");
      }
    };
    s.onerror = () => finish("unreachable");
    s.onclose = () => finish("unreachable");
  });
}

/** Back in the app after turning on Tailscale or Surge: check the routes again. */
export function resumed() {
  if (pairing()?.away) void checkRoutes();
  retryAll();
}

/** The Tailscale sheet ("连上 Tailscale 网络"): open for a host name, or for the pairing in progress. */
export const tailscaleSheet = signal<{ host: string } | null>(null);
