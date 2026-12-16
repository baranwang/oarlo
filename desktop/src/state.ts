// What the tray panel shows, refreshed from the bridge every two seconds.
import { signal } from "nsh";
import { Bridge } from "oarlo-desktop";

export type Session = {
  session_id: string;
  agent: "claude" | "codex";
  title: string;
  cwd: string;
  status: "idle" | "working" | "waiting";
  pending: number;
};

export type State = {
  running: boolean;
  status: { version: string; devices: number; codex: boolean; sessions: number; waiting: number } | null;
  sessions: Session[];
  pairing: { link: string; code: string; routes: { type: string; url: string; label: string | null }[]; qr: string[] } | null;
  devices: { id: string; name: string; online: boolean; last_seen: number }[];
  plugin: boolean;
  cli: string | null;
  chatgpt_private: boolean;
};

export const state = signal<State | null>(null);
/** "external" when an `oarlo daemon` started outside the app is the one running. */
export const mode = signal<"starting" | "started" | "external" | "failed">("starting");
export const notice = signal<{ text: string; error: boolean } | null>(null);

export async function request(op: string, body: Record<string, unknown> = {}): Promise<any> {
  return JSON.parse(await Bridge.request(op, JSON.stringify(body)));
}

export async function refresh() {
  try {
    state.set(await request("state"));
  } catch (e) {
    notice.set({ text: String((e as Error)?.message ?? e), error: true });
  }
}

export async function start() {
  try {
    mode.set((await Bridge.start()) as "started" | "external");
  } catch (e) {
    mode.set("failed");
    notice.set({ text: String((e as Error)?.message ?? e), error: true });
  }
  await refresh();
}

/** Runs a setup action, then shows how it went. */
export async function act(op: string, body: Record<string, unknown>, done: string) {
  notice.set({ text: "Working…", error: false });
  try {
    await request(op, body);
    notice.set({ text: done, error: false });
  } catch (e) {
    notice.set({ text: String((e as Error)?.message ?? e), error: true });
  }
  await refresh();
}
