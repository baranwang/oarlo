// Driven by scripts/e2e-app.sh, which starts two bridges ("Host A" with a scripted
// session, "Host B" with a waiting permission) and puts a pairing link for A and an
// address and code for B in config.json; with the committed `"url": null` this is skipped.
import { expect, open, test } from "nsh/test";
import config from "./config.json";

test("the phone flow against two live hosts", async () => {
  const c = config as any;
  if (!c.url) return;
  const app = await open("../App.tsx", { network: "live", locale: "en-US" });
  app.onDialog((d) => (d.title?.startsWith("Remove") ? "Remove" : null));

  // Host A from its link (the QR code's content): confirm, then home.
  await app.waitFor("id:welcome");
  // A real platform can't hand the app a link: type A's address and code, from the link, instead.
  const real = (await app.screenshot().catch(() => new Uint8Array())).length > 100;
  if (real) {
    const q = new URL(c.url.replace(/^oarlo:/, "https:")).searchParams;
    await app.press("id:manual");
    await app.type("id:address", (q.get("r") ?? "").replace(/^wss?:\/\//, ""));
    await app.type("id:code", q.get("c") ?? "");
    await app.press("id:continue");
  } else await app.openWithUrl(c.url);
  // On a real platform (its own language): pair, open the chat, and look at the composer at rest
  // and focused; the rest of the flow runs headless.
  if (real) {
    await app.waitFor("id:confirm-pair");
    await app.press("id:confirm-pair");
    await app.press("text:Fix the login bug", { timeout: 15000 } as any).catch(async () => {
      await app.waitFor("text:Fix the login bug", { timeout: 15000 });
      await app.press("text:Fix the login bug");
    });
    await app.waitFor("text:Why does login fail?", { timeout: 10000 });
    await app.wait(800);
    await app.screenshot("/tmp/kubai-work/ios/composer-rest.png");
    await app.type("id:composer", "能帮我看看这个错误吗");
    await app.wait(1200);
    await app.screenshot("/tmp/kubai-work/ios/composer-focused.png");
    return;
  }
  await app.waitFor('text:Pair with "Host A"?');
  await app.waitFor("role:button[Pair]");
  await app.press("id:confirm-pair");
  await app.waitFor("text:Fix the login bug", { timeout: 10000 });

  // Host B by address and pairing code, from the Hosts page.
  await app.press("id:hosts");
  await app.press("id:add-host");
  await app.press("id:manual");
  await app.type("id:address", c.b.address);
  await app.type("id:code", c.b.code);
  await app.press("id:continue");
  await app.waitFor('text:Pair with "this host"?');
  await app.waitFor("role:button[Pair]");
  await app.press("id:confirm-pair");
  await app.waitFor("id:home", { timeout: 10000 });

  // Requests from both hosts in one "Needs you", oldest first; B's answered from home.
  const ids = JSON.parse(app.storage().hosts).map((h: any) => h.id);
  expect(ids.length).toBe(2);
  await app.waitFor("text:Needs you · 4", { timeout: 10000 });
  expect(app.shows("text:Upgrade dependencies")).toBe(true);
  expect(app.shows("text:/Host B · Permission · Run a command/")).toBe(true);
  await app.press(`id:needs-${ids[1]}-1 >> role:button[Allow]`);
  await app.waitFor("text:Needs you · 3");

  // Host A's chat: history, the queue, a question, a plan, sending, stopping.
  await app.press("text:Fix the login bug");
  await app.waitFor("text:Why does login fail?");
  await app.waitFor("text:/Earlier reply from/");
  await app.waitFor("text:Run a command");
  expect(app.shows("text:npm test")).toBe(true);
  expect(app.shows("text:· 1 of 3")).toBe(true);
  // Hidden, it leaves a chip that brings it back.
  await app.press("id:hide-request");
  await app.press("id:request-chip");
  await app.press("role:button[Allow]");
  await app.waitFor("text:Pick a color?");
  await app.press("role:button[Blue]");
  await app.press("id:send-answer");
  await app.waitFor("text:Approve this plan?");
  await app.press("role:button[Approve]");
  await app.waitFor("text:Approve this plan?", { state: "gone" });

  await app.type("id:composer", "hello from the phone");
  await app.press("id:send");
  await app.waitFor("text:hello from the phone", { timeout: 10000 });
  await app.waitFor("text:/echo: hello from the phone/", { timeout: 10000 });
  await app.press("id:stop");
  await app.wait(1500);
  expect(app.shows("text:Couldn't stop the agent")).toBe(false);

  // The host pages: B's details and routes, then removing B.
  await app.back();
  await app.press("id:hosts");
  await app.waitFor("text:/Online · Local network/");
  await app.press(`id:host-${ids[1]}`);
  await app.waitFor("id:host-detail");
  expect(app.shows("text:Routes")).toBe(true);
  expect(app.shows("text:/In use/")).toBe(true);
  await app.press("id:remove-host");
  await app.waitFor("id:home");
  expect(JSON.parse(app.storage().hosts).length).toBe(1);
  expect(app.dialogs()[0]).toMatchObject({ title: "Remove Host B?" });
});
