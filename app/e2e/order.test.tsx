// Reordering on iOS, mid-drag: the hosts page in edit mode and a host's route sheet, for checking
// that the handle takes the finger from the scroll view and the sheet:
// `nsh test e2e/order.test.tsx --target ios` (skipped headless: it draws nothing).
import { expect, open, test } from "nsh/test";

const host = (id: string, name: string) => ({
  id, name, kind: "mac", token: "t", paired_at: 1765900000,
  routes: [
    { type: "lan", url: `ws://192.168.50.50:7600/${id}` },
    { type: "lan", url: `ws://192.168.50.51:7600/${id}` },
    { type: "lan", url: `ws://192.168.50.52:7600/${id}` },
    { type: "private", url: `ws://100.82.14.7:7600/${id}`, label: "Tailscale" },
  ],
});

test("reorder mid-drag", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-Hans-CN",
    storage: { hosts: JSON.stringify([host("a", "MacBook Pro"), host("b", "Mac mini"), host("c", "Studio")]), device: JSON.stringify({ id: "d", name: "iPhone" }) },
  });
  await app.wait(1500);
  if ((await app.screenshot().catch(() => new Uint8Array())).length < 100) return;
  await app.waitFor("id:hosts");
  await app.wait(1000);
  await app.press("id:hosts");
  await app.waitFor("id:hosts-page");
  await app.wait(600);
  await app.press("id:edit-order");
  await app.wait(400);
  await app.dragAndHold("id:drag-a", { y: 90 });
  await app.screenshot("/tmp/kubai-work/order-hosts-mid.png");
  await app.drop();
  await app.wait(500);
  expect(JSON.parse(app.storage().hosts)[0].id).toBe("b");
  await app.screenshot("/tmp/kubai-work/order-hosts-after.png");
  await app.press("id:edit-order");
  await app.press("id:host-a");
  await app.wait(600);
  await app.press("id:edit-routes");
  await app.wait(800);
  await app.dragAndHold("id:drag-ws://192.168.50.50:7600/a", { y: 80 });
  await app.screenshot("/tmp/kubai-work/order-routes-mid.png");
  await app.drop();
  await app.wait(500);
  await app.screenshot("/tmp/kubai-work/order-routes-after.png");
  expect(JSON.parse(app.storage().hosts).find((h: { id: string }) => h.id === "a").routes[0].url).toBe("ws://192.168.50.51:7600/a");
});
