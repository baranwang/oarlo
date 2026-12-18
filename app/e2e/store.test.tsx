// The App Store screenshots, driven by scripts/store-shots.sh: two live bridges with scripted
// sessions, one phone app in a simulator (an iPhone of 6.9", an iPad of 13"), pictures written to
// app/store/<locale>/screenshots/<phone|tablet>/. With the committed `"url": null` it is skipped.
import { open, test } from "nsh/test";
import config from "./store.json";

test("App Store screenshots", async () => {
  const c = config as any;
  if (!c.url) return;
  const app = await open("../App.tsx", { network: "live", locale: c.locale });
  const shot = async (n: string) => {
    await app.wait(900);
    await app.screenshot(`${c.out}/${n}.png`);
  };

  // Host A by its address and code, then host B from the Hosts page.
  await app.waitFor("id:welcome");
  const q = new URL(c.url.replace(/^oarlo:/, "https:")).searchParams;
  await app.press("id:manual");
  await app.type("id:address", (q.get("r") ?? "").replace(/^wss?:\/\//, ""));
  await app.type("id:code", q.get("c") ?? "");
  await app.press("id:continue");
  await app.waitFor("id:confirm-pair");
  await app.press("id:confirm-pair");
  await app.waitFor(`text:${c.titles[0]}`, { timeout: 20000 });
  await app.press("id:hosts");
  await app.press("id:add-host");
  await app.press("id:manual");
  await app.type("id:address", c.b.address);
  await app.type("id:code", c.b.code);
  await app.press("id:continue");
  await app.waitFor("id:confirm-pair");
  await app.press("id:confirm-pair");
  await app.waitFor("id:home", { timeout: 15000 });
  await app.wait(2500);

  // Where the sessions sit beside the chat (an iPad) every picture has a chat open; else the first is
  // the home page. `only` (a Duo, whose simulator has no back button for the driver to press): one
  // picture per run, 0 the home page, 1-3 a session.
  const one = c.only !== "all";
  const sessions = [0, 1, 2];
  if (!c.wide && (!one || c.only === 0)) await shot("01"); // home: what needs you, the sessions
  // A session with a permission, one with a question, one with a plan.
  for (const i of sessions) {
    if (one && c.only !== i + 1) continue;
    await app.press(`text:${c.titles[i]}`);
    await app.waitFor(`text:${c.lines[i]}`, { timeout: 15000 });
    await shot(`0${c.wide ? i + 1 : i + 2}`);
    if (c.wide || one) continue; // the next session is in the column beside it, or the next run
    await app.back();
    await app.waitFor("id:home");
  }
  if (c.wide) {
    await app.back();
    await app.waitFor("id:home");
    await app.press("id:hosts");
    await app.waitFor("id:hosts-page");
    await shot("04"); // the hosts
  }
});
