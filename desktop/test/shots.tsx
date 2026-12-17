import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { Settings } from "../src/Settings";
import { start } from "../src/state";
import { loadFonts } from "../src/ui";

loadFonts();
void start();
mount(() => <Window id="settings" titleBar={{ style: "hidden", height: 52, controlsOffset: { x: 24, y: 24 } }}>{Settings}</Window>);
