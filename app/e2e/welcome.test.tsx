// The first-run page and the in-app scanner on iOS (the simulator has no camera, so the scanner says
// so): `nsh test e2e/welcome.test.tsx --target ios` (skipped headless: it draws nothing).
import { open, test } from "nsh/test";

test("welcome and scanner", async () => {
  const app = await open("../App.tsx", { locale: "zh-Hans-CN" });
  await app.wait(2500);
  if ((await app.screenshot().catch(() => new Uint8Array())).length < 100) return;
  const OUT = "/tmp/kubai-work/ios";
  await app.screenshot(`${OUT}/welcome.png`);
  await app.press("id:scan");
  await app.wait(1500);
  await app.screenshot(`${OUT}/scan.png`);
});
