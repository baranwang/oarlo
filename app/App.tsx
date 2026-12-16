import { effect, lifecycle, mount, Text, UrlScheme, View } from "nsh";
import { NavStack } from "nsh/base";
import { t } from "nsh/i18n";
import { Window } from "nsh/desktop";
import { AddHost, openLink, Pairing, TailscaleSheet, Welcome } from "./src/Add";
import { Chat } from "./src/Chat";
import { Home } from "./src/Home";
import { HostDetail, Hosts, RouteDetail } from "./src/HostPages";
import { banner, hostById, hostName, hosts, load, loaded, pairing, resumed, sessions, toast } from "./src/hosts";
import { describe, Kubai, nav, permissionTitle, requestIcon } from "./src/ui";

// `oarlo pair` shows a QR code of an `oarlo://pair?...` link; the camera opens it here.
UrlScheme.on("open", ({ url }) => void openLink(url));
void load(t("device.default"));

// Back from turning on Tailscale or Surge (or any trip away): check the routes again.
let wasAway = false;
effect(() => {
  const now = lifecycle();
  if (now === "active" && wasAway) resumed();
  wasAway = now !== "active";
});

// Banners and toasts leave on their own.
effect(() => {
  if (!banner()) return;
  const b = banner();
  setTimeout(() => banner() === b && banner.set(null), 5000);
});
effect(() => {
  if (!toast()) return;
  const m = toast();
  setTimeout(() => toast() === m && toast.set(null), 3000);
});

/** "dev-server · Permission: Run a command", for a request from a chat not on screen. */
function Banner() {
  const b = () => banner()!;
  const top = () => nav.routes()[nav.routes().length - 1];
  const here = () => top().name === "chat" && (top() as any).host === b().host && (top() as any).id === b().session_id;
  const what = () => (b().kind === "permission" ? permissionTitle(b()) : describe(b()));
  return (
    <If when={!here()}>
      <View
        role="button"
        testID="banner"
        onPress={() => {
          nav.push({ name: "chat", host: b().host, id: b().session_id });
          banner.set(null);
        }}
        class="absolute left-3 right-3 flex-row items-center gap-3 rounded-[28px] border border-border bg-background px-4 py-3 shadow-lg active:opacity-80"
        style={{ top: 48 }}
      >
        <Kubai name={requestIcon(b().kind)} size={28} />
        <View class="flex-1">
          <Text class="line-clamp-2 text-[15px] font-semibold text-foreground">
            {hostById(b().host) ? hostName(hostById(b().host)!) : ""} · {t("banner.text", { kind: t(`kind.${b().kind}`), title: what() })}
          </Text>
          <Text class="line-clamp-1 text-[13px] text-muted-foreground">{sessions()[b().host]?.[b().session_id]?.title ?? ""}</Text>
        </View>
      </View>
    </If>
  );
}

function Screens() {
  return (
    <NavStack state={nav} style={{ flex: 1 }}>
      {(r) => {
        switch (r.name) {
          case "chat":
            return <Chat host={r.host} id={r.id} />;
          case "hosts":
            return <Hosts />;
          case "host":
            return <HostDetail id={r.id} />;
          case "route":
            return <RouteDetail host={r.host} url={r.url} />;
          case "add":
            return <AddHost />;
          default:
            return <Home />;
        }
      }}
    </NavStack>
  );
}

function App() {
  return (
    <View class="flex-1 bg-background">
      <If when={loaded()}>
        <If when={pairing()} else={<If when={hosts().length > 0} else={<Welcome />}><Screens /></If>}>
          <Pairing />
        </If>
      </If>
      <TailscaleSheet />
      <If when={banner()}>
        <Banner />
      </If>
      <If when={toast()}>
        {(m) => (
          <View testID="toast" class="absolute bottom-10 self-center rounded-full bg-foreground px-4 py-2" style={{ marginBottom: "env(safe-area-inset-bottom)" }}>
            <Text class="text-[14px] text-background">{m()}</Text>
          </View>
        )}
      </If>
    </View>
  );
}

mount(() => <Window id="main">{App}</Window>);
