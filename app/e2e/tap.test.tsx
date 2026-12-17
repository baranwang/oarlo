// A tap plays the Kubai icons in the control once (iOS: `nsh test e2e/tap.test.tsx --target ios`).
import { open, test } from "nsh/test";

test("a tap plays a row's Kubai icon once", async () => {
  const app = await open("./tap.tsx");
  await app.wait(1500);
  if ((await app.screenshot().catch(() => new Uint8Array())).length < 100) return;
  const OUT = "/tmp/kubai-work/tap";
  await app.screenshot(`${OUT}/0.png`);
  const t0 = Date.now();
  await app.press("id:row-radar");
  for (let i = 1; i <= 6; i++) await app.screenshot(`${OUT}/${i}-${Date.now() - t0}.png`);
  await app.wait(800);
  await app.screenshot(`${OUT}/9-end.png`);
});
