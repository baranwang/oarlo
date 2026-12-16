import { expect, open, test } from "nsh/test";
import { merge, parseAddress } from "./src/bridge";
import { toolIcon } from "./src/Chat";
import { ago, sorted } from "./src/Sessions";

const TOKEN = "ab".repeat(32);

test("accepts the addresses `oarlo pair` prints", () => {
  const ws = `ws://100.64.1.2:7600/?token=${TOKEN}`;
  expect(parseAddress(ws)).toBe(ws);
  expect(parseAddress(`  ${ws}\n`)).toBe(ws);
  expect(parseAddress(`oarlo://pair?url=${encodeURIComponent(ws)}`)).toBe(ws);
  expect(parseAddress("ws://100.64.1.2:7600/")).toBe(null);
  expect(parseAddress("https://example.com/?token=" + TOKEN)).toBe(null);
  expect(parseAddress("oarlo://pair")).toBe(null);
});

test("lists sessions that need the user first", () => {
  const s = (id: string, status: any, updated: number) =>
    ({ session_id: id, status, updated, agent: "claude", title: id, cwd: "/", pending: 0, can_send: true, can_stop: true }) as const;
  const order = sorted({ a: s("a", "idle", 9), b: s("b", "waiting", 1), c: s("c", "working", 2), d: s("d", "idle", 10) });
  expect(order.map((x) => x.session_id)).toEqual(["b", "c", "d", "a"]);
});

test("rows say how long ago, tool rows pick their icon", () => {
  expect([ago(1000, 1030), ago(1000, 1000 + 300), ago(1000, 1000 + 7200), ago(1000, 1000 + 3 * 86400)]).toEqual(["now", "5m", "2h", "3d"]);
  expect([toolIcon("Bash"), toolIcon("Edit"), toolIcon("Grep"), toolIcon("WebFetch"), toolIcon("Task")]).toEqual([
    "terminal",
    "file-pen",
    "search",
    "globe",
    "wrench",
  ]);
});

test("merging drops items already shown", () => {
  const a = [{ role: "user" as const, text: "hi", uuid: "1" }];
  expect(merge(a, [{ role: "user", text: "hi", uuid: "1" }, { role: "assistant", text: "yo", uuid: "2" }]).length).toBe(2);
});

test("pairing rejects a wrong address and keeps a right one", async () => {
  const app = await open("./App.tsx");
  await app.type("id:address", "hello");
  await app.press("id:connect");
  await app.waitFor("text:/doesn't look like an Oarlo address/");
  await app.clear("id:address");
  await app.type("id:address", `ws://127.0.0.1:9/?token=${TOKEN}`);
  await app.press("id:connect");
  await app.waitFor("text:Sessions");
  expect(app.storage().bridge).toBe(`ws://127.0.0.1:9/?token=${TOKEN}`);
  await app.waitFor("text:/Can't reach your computer|Connecting/");

  // Unpairing asks first, then forgets the address and goes back to the first screen.
  app.onDialog((d) => (d.title === "Unpair from this computer?" ? "Unpair" : null));
  await app.press("id:unpair");
  await app.waitFor("id:address");
  expect(app.storage().bridge).toBe(undefined);
});

test("an oarlo:// link pairs", async () => {
  const ws = `ws://127.0.0.1:9/?token=${TOKEN}`;
  const app = await open("./App.tsx");
  await app.openWithUrl(`oarlo://pair?url=${encodeURIComponent(ws)}`);
  await app.waitFor("text:Sessions");
  expect(app.storage().bridge).toBe(ws);
});
