import { mount, View } from "nsh";
import { Window } from "nsh/desktop";
import { Popover } from "../src/Popover";
import { start } from "../src/state";
import { loadFonts } from "../src/ui";

loadFonts();
void start();
mount(() => <Window id="main">{() => <View class="flex-1 items-start p-0"><Popover /></View>}</Window>);
