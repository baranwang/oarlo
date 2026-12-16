import { expect, open, test } from "nsh/test";

const LINK = "oarlo://pair?h=abc&n=Mac&k=mac&c=123456&r=ws%3A%2F%2F100.64.0.2%3A7600";
const base = {
  running: true,
  status: { version: "0.1.0", devices: 1, codex: true, sessions: 2, waiting: 1 },
  sessions: [
    { session_id: "s1", agent: "claude", title: "Fix the login bug", cwd: "/Users/me/app", status: "waiting", pending: 1 },
    { session_id: "t1", agent: "codex", title: "", cwd: "/Users/me/api", status: "idle", pending: 0 },
  ],
  pairing: { link: LINK, code: "123456", routes: [{ type: "private", url: "ws://100.64.0.2:7600", label: "Tailscale" }], qr: ["1110", "1010", "1110", "0001"] },
  devices: [{ id: "dev-1", name: "Test iPhone", online: true, last_seen: 0 }],
  plugin: false,
  cli: "/x/oarlo",
  chatgpt_private: true,
};

function fake(state: any, calls: string[]) {
  return {
    "oarlo-desktop": {
      "Bridge.start": async () => "started",
      "Bridge.request": async (op: string) => {
        calls.push(op);
        if (op === "install") state.plugin = true;
        if (op === "codex_desktop") state.chatgpt_private = false;
        if (op === "revoke") state.devices = [];
        return JSON.stringify(op === "state" ? state : { ok: true });
      },
    },
  };
}

test("shows the bridge, the pairing code and the sessions", async () => {
  const calls: string[] = [];
  const app = await open("./panel.tsx", { platform: "macos", width: 340, height: 600, modules: fake({ ...base }, calls) });
  await app.waitFor("text:Bridge running · 1 device online");
  expect(app.shows("id:qr")).toBe(true);
  expect(app.shows("text:ws://100.64.0.2:7600")).toBe(true);
  expect(app.shows("text:123456")).toBe(true);
  expect(app.shows("text:Test iPhone")).toBe(true);
  expect(app.shows("text:Fix the login bug")).toBe(true);
  expect(app.shows("text:~/api")).toBe(true);
  await app.press("id:copy");
  expect(await app.clipboard()).toBe(LINK);
});

test("installs the plugin and connects ChatGPT", async () => {
  const calls: string[] = [];
  const app = await open("./panel.tsx", { platform: "macos", width: 340, height: 600, modules: fake({ ...base }, calls) });
  await app.waitFor("id:install");
  await app.press("id:install");
  await app.waitFor("text:Installed");
  await app.press("id:codex");
  await app.waitFor("text:Connected");
  expect(calls).toContain("install");
  expect(calls).toContain("codex_desktop");
  await app.press("id:revoke-dev-1");
  await app.waitFor("text:Test iPhone can no longer connect.");
  expect(calls).toContain("revoke");
});

test("offers to start a bridge that is not running", async () => {
  const app = await open("./panel.tsx", {
    platform: "macos",
    modules: {
      "oarlo-desktop": {
        "Bridge.start": async () => {
          throw new Error("the bridge did not start");
        },
        "Bridge.request": async () => JSON.stringify({ ...base, running: false, status: null, sessions: [] }),
      },
    },
  });
  await app.waitFor("text:The bridge is not running");
  expect(app.shows("id:start")).toBe(true);
  expect(app.shows("text:the bridge did not start")).toBe(true);
});
