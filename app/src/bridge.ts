// The connection to the Oarlo bridge on the computer, and what it reports: sessions,
// their messages, and the requests (approvals, questions, plans) waiting on the user.
// Protocol: bridge/src/server.rs.
import { signal, Storage } from "nsh";

export type Agent = "claude" | "codex";
export type Status = "idle" | "working" | "waiting";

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
};

export type Item = {
  role: "user" | "assistant" | "tool";
  text?: string;
  name?: string;
  summary?: string;
  uuid?: string;
  origin?: string;
};

export type Question = {
  question: string;
  header?: string;
  multiSelect?: boolean;
  options?: { label: string; description?: string }[];
};

export type Request = {
  id: number;
  session_id: string;
  kind: "permission" | "question" | "plan";
  tool_name: string;
  tool_input: Record<string, any>;
  created: number;
};

export type Answer = { allow: true } | { deny: string | null } | { answers: Record<string, string> };

const KEY = "bridge";

export const address = signal<string | null>(null);
export const connection = signal<"connecting" | "online" | "offline">("offline");
export const sessions = signal<Record<string, Session>>({});
export const requests = signal<Record<number, Request>>({});
/** Chat items per session, oldest first; only for sessions whose chat was opened. */
export const chats = signal<Record<string, Item[]>>({});

/**
 * The bridge address from what the user pasted or a link opened: `ws(s)://host:port/?token=…`
 * as `oarlo-bridge pair` prints it, or `oarlo://pair?url=<that address>`.
 */
export function parseAddress(text: string): string | null {
  let s = text.trim();
  if (s.startsWith("oarlo:")) {
    const q = s.indexOf("?");
    const url = q < 0 ? null : new URLSearchParams(s.slice(q + 1)).get("url");
    if (!url) return null;
    s = url;
  }
  if (!/^wss?:\/\/[^/?#\s]+\/?\?(.*&)?token=[0-9a-f]{32,}(&.*)?$/i.test(s)) return null;
  return s;
}

let socket: WebSocket | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let nextRid = 1;
const replies = new Map<number, (reply: any) => void>();

export async function load() {
  const saved = await Storage.getItem(KEY);
  if (saved) {
    address.set(saved);
    connect();
  }
}

export async function pair(addr: string) {
  await Storage.setItem(KEY, addr);
  address.set(addr);
  connect();
}

export async function unpair() {
  await Storage.removeItem(KEY);
  address.set(null);
  disconnect();
  sessions.set({});
  requests.set({});
  chats.set({});
}

function disconnect() {
  clearTimeout(retry);
  const s = socket;
  socket = null;
  s?.close();
  connection.set("offline");
}

export function connect() {
  disconnect();
  const addr = address();
  if (!addr) return;
  connection.set("connecting");
  const s = new WebSocket(addr);
  socket = s;
  s.onopen = () => {
    if (socket !== s) return;
    connection.set("online");
    // The bridge sends the current sessions and requests first.
    sessions.set({});
    requests.set({});
  };
  s.onmessage = (e) => {
    if (socket === s) handle(JSON.parse(String(e.data)));
  };
  s.onclose = () => {
    if (socket !== s) return;
    socket = null;
    connection.set("offline");
    for (const reply of replies.values()) reply({ error: "disconnected" });
    replies.clear();
    retry = setTimeout(connect, 2000);
  };
}

function handle(m: any) {
  if (m.rid !== undefined && m.rid !== null) {
    replies.get(m.rid)?.(m);
    replies.delete(m.rid);
    return;
  }
  switch (m.type) {
    case "session":
      sessions.update((all) => ({ ...all, [m.session.session_id]: m.session }));
      break;
    case "session_end":
      sessions.update(({ [m.session_id]: _, ...rest }) => rest);
      break;
    case "message":
      chats.update((all) => (all[m.session_id] ? { ...all, [m.session_id]: merge(all[m.session_id], [m.item]) } : all));
      break;
    case "pending":
      requests.update((all) => ({ ...all, [m.request.id]: m.request }));
      break;
    case "resolved":
      requests.update(({ [m.id]: _, ...rest }) => rest);
      break;
  }
}

/** Sends a request and resolves with the reply; rejects with the bridge's error. */
export function call(op: string, args: Record<string, unknown> = {}): Promise<any> {
  return new Promise((resolve, reject) => {
    if (!socket || connection() !== "online") return reject(new Error("Not connected to your computer"));
    const rid = nextRid++;
    const timer = setTimeout(() => {
      replies.delete(rid);
      reject(new Error("Your computer did not answer"));
    }, 15000);
    replies.set(rid, (reply) => {
      clearTimeout(timer);
      if (reply.error) reject(new Error(reply.error));
      else resolve(reply);
    });
    socket.send(JSON.stringify({ rid, op, ...args }));
  });
}

const keyOf = (i: Item) => `${i.uuid ?? ""}|${i.role}|${i.text ?? i.summary ?? ""}`;

/** Joins two runs of items, dropping repeats (an event can also be in a history read). */
export function merge(a: Item[], b: Item[]): Item[] {
  const seen = new Set(a.map(keyOf));
  return [...a, ...b.filter((i) => !seen.has(keyOf(i)))];
}

export async function openChat(sid: string) {
  const r = await call("history", { session: sid, limit: 100 });
  chats.update((all) => ({ ...all, [sid]: merge(r.items, all[sid] ?? []) }));
}

export const send = (sid: string, text: string) => call("send", { session: sid, text });
export const stop = (sid: string) => call("stop", { session: sid });
export const answer = (id: number, a: Answer) => call("answer", { id, answer: a });
