// The settings window in dark mode on macOS, for comparing (skipped headless).
import { open, test } from "nsh/test";

test("dark screenshot", async () => {
  const app = await open("./shots.tsx", { width: 820, height: 560, locale: "zh-CN", colorScheme: "dark", storage: { setupDone: "1" } });
  await app.wait(2500);
  if ((await app.screenshot().catch(() => new Uint8Array())).length < 100) return;
  await app.screenshot("/tmp/oarlo-shots2/overview-dark.png");
});
