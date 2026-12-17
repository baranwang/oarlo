// Screenshots of the phone app on iOS with a paired host (unreachable here), for checking the layout:
// `nsh test e2e/shots.test.tsx --target ios` (skipped headless: it draws nothing).
import { open, test } from "nsh/test";

const HOST = {
  id: "h1",
  name: "MacBook Pro",
  kind: "mac",
  token: "t",
  paired_at: 1765900000,
  agents: ["claude", "codex"],
  routes: [
    { type: "lan", url: "ws://192.168.50.50:7600" },
    { type: "private", url: "ws://100.82.14.7:7600", label: "Tailscale" },
    { type: "tunnel", url: "wss://oarlo.example.com" },
  ],
};

// More hosts, so the hosts page scrolls and its large title can shrink.
const MORE = ["Mac mini", "Studio", "Build box", "Home server", "Office iMac", "Laptop 2", "NAS"].map((name, i) => ({ ...HOST, id: `m${i}`, name }));

test("phone screenshots", async () => {
  const app = await open("../App.tsx", { locale: "zh-Hans-CN", storage: { hosts: JSON.stringify([HOST, ...MORE]), device: JSON.stringify({ id: "d1", name: "我的 iPhone" }) } });
  await app.wait(2500);
  if ((await app.screenshot().catch(() => new Uint8Array())).length < 100) return;
  const OUT = "/tmp/kubai-work/ios";
  await app.screenshot(`${OUT}/home.png`);
  await app.press("id:hosts");
  await app.wait(800);
  await app.screenshot(`${OUT}/hosts-top.png`);
  await app.scroll("id:hosts-page", 300).catch((e) => console.log("scroll", String(e)));
  await app.wait(800);
  await app.screenshot(`${OUT}/hosts-scrolled.png`);
  await app.back();
  await app.wait(800);
  await app.press("id:hosts");
  await app.wait(800);
  await app.press("id:host-h1");
  await app.wait(800);
  await app.screenshot(`${OUT}/host.png`);
  await app.back();
  await app.wait(600);
  await app.press("id:add-host");
  await app.wait(800);
  await app.screenshot(`${OUT}/add.png`);
});
