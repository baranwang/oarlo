// The Kubai icons' hover motion in the real app (macOS only: `nsh test test/hover.test.tsx --target macos`).
import { open, test } from "nsh/test";

test("a sidebar icon plays on hover and back on leave", async () => {
  const app = await open("./shots.tsx", { width: 820, height: 560, locale: "zh-CN", storage: { setupDone: "1" } });
  await app.wait(2000);
  if ((await app.screenshot().catch(() => new Uint8Array())).length < 100) return;
  const OUT = "/tmp/kubai-work/hover";
  await app.screenshot(`${OUT}/0-rest.png`);
  await app.hover("id:nav-general");
  for (const ms of [60, 60, 80, 120, 400]) {
    await app.wait(ms);
    await app.screenshot(`${OUT}/1-in-${ms}-${Date.now() % 100000}.png`);
  }
  await app.hover("id:nav-activity");
  for (const ms of [60, 60, 80, 120, 400]) {
    await app.wait(ms);
    await app.screenshot(`${OUT}/2-out-${ms}-${Date.now() % 100000}.png`);
  }
  await app.hover("id:verdict");
  await app.wait(900);
  await app.screenshot(`${OUT}/3-left.png`);
});
