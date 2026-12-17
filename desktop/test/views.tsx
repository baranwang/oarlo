// A test entry: the popover and the settings window side by side, as their windows show them.
import { mount, View } from "nsh";
import { Window } from "nsh/desktop";
import { Popover } from "../src/Popover";
import { Settings } from "../src/Settings";
import { start } from "../src/state";

void start();
mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1 flex-row">
        <Popover />
        <Settings />
      </View>
    )}
  </Window>
));
