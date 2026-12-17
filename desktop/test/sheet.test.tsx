// A sheet of the settings window and its native menus on macOS (skipped headless).
import { open, test } from "nsh/test";

test("sheets are windows of their own, placed on the settings window", async () => {
  const app = await open("./shots.tsx", { width: 820, height: 560, locale: "zh-CN", storage: { setupDone: "1" } });
  await app.wait(2000);
  if ((await app.screenshot().catch(() => new Uint8Array())).length < 100) return;
  await app.press("id:nav-routes");
  await app.wait(500);
  await app.press("id:add-route");
  console.log("menu", JSON.stringify(app.menu()));
  await app.chooseMenuItem("私有网络地址…");
  await app.wait(1200);
  const s = app.window("settings").state(), r = app.window("route-sheet").state();
  console.log("settings", JSON.stringify(s?.bounds), "sheet", JSON.stringify(r?.bounds));
  await app.screenshot("/tmp/oarlo-shots2/sheet-parent.png");
  await app.window("route-sheet").screenshot("/tmp/oarlo-shots2/sheet.png");
  await app.window("route-sheet").pressClose().catch(() => {});
});
