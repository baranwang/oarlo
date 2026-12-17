// Oarlo on the desktop: a menu-bar icon (no Dock icon), its popover, the settings window and
// the pairing panel; the bridge runs inside the app. docs/design/desktop.md.
import { effect, mount, View } from "nsh";
import { Application, Tray, Window } from "nsh/desktop";
import { t } from "nsh/i18n";
import off from "./assets/menubar/offTemplate.svg";
import waiting from "./assets/menubar/waitingTemplate.svg";
import online from "./assets/menubar/onlineTemplate.svg";
import problem from "./assets/menubar/problemTemplate.svg";
import { PairPanel } from "./src/PairPanel";
import { Popover } from "./src/Popover";
import { loadLanguage, loadMenuBar, Settings, showInMenuBar } from "./src/Settings";
import { onlineDevices, problems, refresh, serviceOn, setupDone, start, state } from "./src/state";
import { openPairing, openPopover, openSettings, views } from "./src/windows";
import { loadFonts, problemText } from "./src/ui";
import { watchForUpdates } from "./src/updates";

views.popover = Popover;
views.settings = Settings;
views.pairing = () => <PairPanel onDone={() => Window.get("pairing")?.close()} />;

/** The menu-bar icon's state: off, waiting (ring), online (filled), problem (notch and dot). */
function trayState(): { icon: any; tip: string } {
  if (!state()?.running || !serviceOn()) return { icon: off, tip: t("tray.off") };
  const p = problems();
  if (p.length > 0) {
    const short = p[0].code === "port_in_use" ? t("problem.port_short", { port: p[0].port ?? 7600 }) : p[0].code === "route_down" ? problemText(p[0]) : t("problem.tunnel_short");
    return { icon: problem, tip: t("tray.problem", { problem: short }) };
  }
  const n = onlineDevices().length;
  return n > 0 ? { icon: online, tip: t("tray.online", { n }) } : { icon: waiting, tip: t("tray.waiting") };
}

effect(() => {
  if (!showInMenuBar()) return Tray.set(null);
  const s = trayState();
  Tray.set({ icon: s.icon, tooltip: s.tip, onClick: ({ bounds }) => openPopover(bounds) });
});

// Opened again from Launchpad or Finder (and the only way in with the menu-bar icon off).
Application.on("reopen", () => openSettings());

loadFonts();
void loadLanguage();
void loadMenuBar();
void start().then(() => {
  // The first launch opens the set-up guide.
  if (!setupDone()) openSettings("overview");
});
setInterval(() => void refresh(), 2000);
watchForUpdates();

export { openPairing };

mount(() => (
  <Window id="main" open={false}>
    <View />
  </Window>
));
