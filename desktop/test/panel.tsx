// A test entry: the tray panel on its own, as its window shows it.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { Panel } from "../src/Panel";
import { start } from "../src/state";

void start();
mount(() => <Window id="panel">{Panel}</Window>);
