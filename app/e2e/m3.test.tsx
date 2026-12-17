// The drawn (Material 3) controls, previewed in a phone-sized macOS window, since this Mac has no
// Android tooling: `nsh test e2e/m3.test.tsx --target macos` (skipped headless: it draws nothing).
import { open, test } from "nsh/test";

const HOST = { id: "h1", name: "MacBook Pro", kind: "mac", token: "t", paired_at: 1765900000, agents: ["claude"], routes: [{ type: "private", url: "ws://100.82.14.7:7600", label: "Tailscale" }] };

test("material 3 preview", async () => {
  const app = await open("../App.tsx", { width: 402, height: 874, locale: "zh-Hans-CN", storage: { hosts: JSON.stringify([HOST]), device: JSON.stringify({ id: "d1", name: "Pixel" }) } });
  await app.wait(2500);
  if ((await app.screenshot().catch(() => new Uint8Array())).length < 100) return;
  await app.screenshot("/tmp/kubai-work/m3-home.png");
  await app.press("id:hosts >> nth=1");
  await app.wait(600);
  await app.press("id:add-host >> nth=0");
  await app.wait(800);
  await app.screenshot("/tmp/kubai-work/m3-add.png");
});
