import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { Settings } from "../src/Settings";
import { start } from "../src/state";
import { loadFonts, steps } from "../src/ui";

loadFonts();
void start();
mount(() => <Window id="settings" titleBar={{ style: "hidden", height: steps(13), controlsOffset: { x: steps(6), y: steps(6) } }}>{Settings}</Window>);
