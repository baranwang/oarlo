import { mount, UrlScheme } from "nsh";
import { NavStack } from "nsh/base";
import { Window } from "nsh/desktop";
import { address, load, pair, parseAddress } from "./src/bridge";
import { Chat } from "./src/Chat";
import { Pair } from "./src/Pair";
import { Sessions } from "./src/Sessions";
import { nav } from "./src/ui";

// `oarlo pair` prints a QR code of `oarlo://pair?url=…`; the Camera opens it here.
UrlScheme.on("open", ({ url }) => {
  const addr = parseAddress(url);
  if (addr) void pair(addr);
});
void load();

function App() {
  return (
    <If when={address()} else={<Pair />}>
      <NavStack state={nav} class="flex-1 bg-background">
        {(route) => (route.name === "chat" ? <Chat id={route.id} /> : <Sessions />)}
      </NavStack>
    </If>
  );
}

mount(() => <Window id="main">{App}</Window>);
