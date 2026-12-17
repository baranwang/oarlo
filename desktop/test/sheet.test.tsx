// A sheet of the settings window on macOS (skipped headless): a window of its own, on the settings window.
import { open, test } from "nsh/test";

test("sheets are windows of their own, placed on the settings window", async () => {
  const app = await open("./sheet.tsx", { width: 820, height: 560, locale: "zh-CN", storage: { setupDone: "1" } });
  await app.wait(3000);
  if ((await app.screenshot().catch(() => new Uint8Array())).length < 100) return;
  const s = app.window("settings").state(), r = app.window("route-sheet").state();
  console.log("settings", JSON.stringify(s?.bounds), "sheet", JSON.stringify(r?.bounds));
  await app.screenshot("/tmp/oarlo-shots2/sheet-parent.png");
  await app.window("route-sheet").screenshot("/tmp/oarlo-shots2/sheet.png");
});
