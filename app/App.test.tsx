import { expect, open, test } from "nsh/test";
import { classify, merge, mergeRoutes, parseLink, parseManual } from "./src/hosts";
import { failureText } from "./src/Add";

const LINK = "oarlo://pair?h=abc&n=MacBook%20Pro&k=mac&c=123456&r=ws%3A%2F%2F192.168.1.20%3A7600&r=ws%3A%2F%2F100.82.14.7%3A7600";

test("reads pairing links", () => {
  const i = parseLink(LINK)!;
  expect(i).toMatchObject({ id: "abc", name: "MacBook Pro", kind: "mac", code: "123456" });
  expect(i.routes.map((r) => r.type)).toEqual(["lan", "private"]);
  expect(parseLink("oarlo://pair?h=abc&c=1")).toBe(null);
  expect(parseLink("https://example.com")).toBe(null);
});

test("checks typed addresses and codes", () => {
  expect(parseManual("192.168.1.20", "123456")).toMatchObject({ routes: [{ url: "ws://192.168.1.20:7600", type: "lan" }] });
  expect(parseManual("https://oarlo.example.com", "123456")).toMatchObject({ routes: [{ url: "wss://oarlo.example.com", type: "tunnel" }] });
  expect(parseManual("example.com:7600", "123456")).toBe("insecure");
  expect(parseManual("203.0.113.5", "123456")).toBe("insecure");
  expect(parseManual("devbox.local", "12345")).toBe("bad_code");
  expect(parseManual("a b", "123456")).toBe("bad_address");
  expect(classify("ws://100.82.14.7:7600")).toBe("private");
});

test("keeps this device's route order and switches when the host's list changes", () => {
  const mine = [
    { type: "private" as const, url: "ws://100.1.1.1:7600", off: true },
    { type: "lan" as const, url: "ws://192.168.1.2:7600" },
    { type: "lan" as const, url: "ws://10.0.0.9:7600", manual: true },
  ];
  const theirs = [
    { type: "lan" as const, url: "ws://192.168.1.2:7600" },
    { type: "private" as const, url: "ws://100.1.1.1:7600", label: "Tailscale" },
    { type: "tunnel" as const, url: "wss://x.example.com" },
  ];
  expect(mergeRoutes(mine, theirs)).toEqual([
    { type: "private", url: "ws://100.1.1.1:7600", label: "Tailscale", off: true, manual: undefined },
    { type: "lan", url: "ws://192.168.1.2:7600", off: undefined, manual: undefined },
    { type: "lan", url: "ws://10.0.0.9:7600", manual: true, off: undefined },
    { type: "tunnel", url: "wss://x.example.com" },
  ]);
});

test("says why a host can't be reached", () => {
  const r = (type: any, url: string) => ({ type, url });
  expect(failureText("unreachable", [r("private", "ws://100.1.1.1:7600")])).toMatch(/private network/);
  expect(failureText("unreachable", [r("lan", "ws://192.168.1.2:7600")])).toMatch(/same network/);
  expect(failureText("unreachable", [r("lan", "ws://1.2.3.4"), r("tunnel", "wss://oarlo.example.com")])).toMatch(/oarlo\.example\.com/);
  expect(failureText("revoked", [])).toMatch(/no longer accepts/);
});

test("merging drops items already shown", () => {
  const a = [{ role: "user" as const, text: "hi", uuid: "1" }];
  expect(merge(a, [{ role: "user", text: "hi", uuid: "1" }, { role: "assistant", text: "yo", uuid: "2" }]).length).toBe(2);
});

test("a link to a host that can't be reached shows why, and offers to check again", async () => {
  const app = await open("./App.tsx", { locale: "en-US" });
  await app.waitFor("id:welcome");
  await app.openWithUrl("oarlo://pair?h=abc&n=Desk&k=mac&c=123456&r=ws%3A%2F%2F127.0.0.1%3A9&r=ws%3A%2F%2F100.64.0.9%3A9");
  await app.waitFor('text:Pair with "Desk"?');
  await app.waitFor("role:button[Check again]", { timeout: 15000 });
  expect(app.shows("text:Not on the same network")).toBe(true);
  expect(app.shows("text:At least one route must connect before you can pair.")).toBe(true);
  // The private route says how to fix it, with no sign-in of Oarlo's own.
  expect(app.shows("text:Not on this network yet. Checks again when you're back")).toBe(true);
  expect(app.shows("id:connect-tailscale")).toBe(false);
  await app.press("id:cancel-pair");
  await app.waitFor("id:welcome");
  expect(app.storage().hosts).toBe(undefined);
});

test("a typed public address without https is refused", async () => {
  const app = await open("./App.tsx", { locale: "en-US" });
  await app.press("id:manual");
  await app.type("id:address", "example.com");
  await app.type("id:code", "123456");
  await app.press("id:continue");
  await app.waitFor("text:Public addresses must use an encrypted connection (https).");
});

test("speaks Chinese", async () => {
  const app = await open("./App.tsx", { locale: "zh-Hans-CN" });
  await app.waitFor("text:在手机上和主机里的 Claude Code、Codex 对话。");
  expect(app.shows("text:扫描二维码")).toBe(true);
});

test("hosts and routes are reordered by dragging their handles", async () => {
  const host = (id: string, name: string) => ({
    id, name, kind: "mac", token: "t", paired_at: 1765900000,
    routes: [
      { type: "lan", url: `ws://192.168.0.1:9/${id}` },
      { type: "lan", url: `ws://192.168.0.2:9/${id}` },
      { type: "private", url: `ws://100.64.0.9:9/${id}` },
    ],
  });
  const app = await open("./App.tsx", {
    locale: "en-US",
    storage: { hosts: JSON.stringify([host("a", "A"), host("b", "B"), host("c", "C")]), device: JSON.stringify({ id: "d", name: "iPhone" }) },
  });
  const order = () => (JSON.parse(app.storage().hosts) as { id: string; routes: { url: string }[] }[]);
  await app.press("id:hosts >> nth=0");
  await app.waitFor("id:hosts-page");
  await app.press("id:edit-order >> nth=0");
  // About one row down: past B, not past C.
  await app.drag("id:drag-a", { y: 70 });
  await app.wait(500);
  expect(order().map((h) => h.id)).toEqual(["b", "a", "c"]);

  await app.press("id:edit-order >> nth=0");
  await app.press("id:host-a");
  await app.press("id:edit-routes");
  await app.waitFor("id:route-order");
  // The private route up past both local ones: one order across kinds, tried top down.
  await app.drag("id:drag-ws://100.64.0.9:9/a", { y: -200 });
  await app.wait(500);
  expect(order()[1].routes.map((r) => r.url)).toEqual(["ws://100.64.0.9:9/a", "ws://192.168.0.1:9/a", "ws://192.168.0.2:9/a"]);
  await app.press("id:route-order-done");
});

test("on a wide screen the sessions have a column of their own, and a prompt where the chat will be", async () => {
  const storage = { hosts: JSON.stringify([{ id: "a", name: "A", kind: "mac", token: "t", paired_at: 1765900000, routes: [{ type: "lan", url: "ws://192.168.0.1:9" }] }]), device: JSON.stringify({ id: "d", name: "iPad" }) };
  const wide = await open("./App.tsx", { locale: "en-US", width: 1032, height: 1376, storage });
  await wide.waitFor("id:home");
  expect(wide.shows("id:no-chat")).toBe(true);
  const narrow = await open("./App.tsx", { locale: "en-US", width: 402, height: 874, storage });
  await narrow.waitFor("id:home");
  expect(narrow.shows("id:no-chat")).toBe(false);
});
