// The settings window on Routes with "Add a private network" open, for test/sheet.test.tsx: on macOS
// the add buttons are AppKit's, which the test driver does not press.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { Settings } from "../src/Settings";
import { panel } from "../src/Routes";
import { start } from "../src/state";
import { loadFonts, steps } from "../src/ui";
import { page } from "../src/windows";

loadFonts();
void start();
page.set("routes");
setTimeout(() => panel.set("private"), 1500);
mount(() => <Window id="settings" titleBar={{ style: "hidden", height: steps(13), controlsOffset: { x: steps(6), y: steps(6) } }}>{Settings}</Window>);
