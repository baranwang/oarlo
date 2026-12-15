// Driven by scripts/e2e-app.sh, which starts a bridge with a scripted session and
// puts its address in config.json; with the committed `"url": null` this is skipped.
import { expect, open, test } from "nsh/test";
import config from "./config.json";

test("the phone flow against a live bridge", async () => {
  if (!config.url) return;
  const app = await open("../App.tsx", { network: "live", storage: { bridge: config.url } });

  // The session list, then its chat with the transcript's history.
  await app.waitFor("text:Fix the login bug", { timeout: 10000 });
  expect(app.shows("text:/Needs you/")).toBe(true);
  await app.press("text:Fix the login bug");
  await app.waitFor("text:Why does login fail?");
  await app.waitFor("text:/Earlier reply from/");

  // Requests come one at a time, oldest first.
  await app.waitFor("text:Allow Bash?");
  expect(app.shows("text:npm test")).toBe(true);
  expect(app.shows("text:2 more waiting after this one")).toBe(true);
  await app.press("role:button[Allow]");

  await app.waitFor("text:Pick a color?");
  await app.press("role:button[Blue]");

  await app.waitFor("text:Approve this plan?");
  await app.press("role:button[Approve]");
  await app.waitFor("text:Approve this plan?", { state: "gone" });

  // A message from the phone reaches the session, and its reply streams back.
  await app.type("id:composer", "hello from the phone");
  await app.press("id:send");
  await app.waitFor("text:hello from the phone", { timeout: 10000 });
  await app.waitFor("text:/echo: hello from the phone/", { timeout: 10000 });

  // The session is still working: stop it.
  // Headless draws both the system header item and the drawn header: take one.
  await app.press("id:stop >> nth=0");
  await app.wait(1500);
  expect(app.shows("text:/stopping needs|Not connected|did not answer/")).toBe(false);
});
