// Screenshots of the real app on macOS against the running bridge, for comparing with Figma:
// `nsh test test/shots.test.tsx --target macos` (skipped headless: it draws nothing there).
import { open, test } from "nsh/test";

test("screenshots", async () => {
  const OUT = "/tmp/oarlo-shots2";
  const app = await open("./shots.tsx", { width: 820, height: 560, locale: "zh-CN", storage: { setupDone: "1" } });
  await app.wait(2500);
  // Headless runs draw nothing: only a real platform (`--target macos`) takes these.
  if ((await app.screenshot().catch(() => new Uint8Array())).length < 100) return;
  await app.screenshot(`${OUT}/overview.png`);
  for (const p of ["devices", "routes", "agents", "activity", "general"]) {
    await app.press(`id:nav-${p}`);
    await app.wait(700);
    await app.screenshot(`${OUT}/${p}.png`);
  }
  const pop = await open("./shots-popover.tsx", { width: 320, height: 300, locale: "zh-CN", storage: { setupDone: "1" } });
  await pop.wait(2000);
  await pop.screenshot(`${OUT}/popover.png`);
});
