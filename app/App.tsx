import { effect, lifecycle, mount, Text, UrlScheme, View } from "nsh";
import { NavStack } from "nsh/base";
import { t } from "nsh/i18n";
import { Window } from "nsh/desktop";
import { Device } from "oarlo-app";
import { AddHost, openLink, Pairing, Welcome } from "./src/Add";
import { Chat } from "./src/Chat";
import { Home } from "./src/Home";
import { HostDetail, Hosts, RouteDetail } from "./src/HostPages";
import { banner, hostById, hostName, hosts, load, loaded, pairing, resumed, sessions, toast } from "./src/hosts";
import { describe, Kubai, nav, permissionTitle, requestIcon, steps } from "./src/ui";
import { checkForPackageUpdate } from "./src/updates";

// `oarlo pair` shows a QR code of an `oarlo://pair?...` link; the camera opens it here.
UrlScheme.on("open", ({ url }) => void openLink(url));
// The phone's name on the hosts: the system's, else a placeholder (the desktop preview, tests).
async function systemName() {
  try {
    return await Device.name();
  } catch {
    return "";
  }
}
void systemName().then((name) => load(name || t("device.default"), t("device.default")));

// Back from turning on Tailscale or Surge (or any trip away): check the routes again, and for a
// newer build of the app's code, which runs from the next cold start.
let wasAway = false;
void checkForPackageUpdate();
effect(() => {
  const now = lifecycle();
  if (now === "active" && wasAway) {
    resumed();
    void checkForPackageUpdate();
  }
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
        class="absolute left-3 right-3 top-12 flex-row items-center gap-3 rounded-4xl border border-border bg-background px-4 py-3 shadow-lg active:opacity-80"
      >
        <Kubai name={requestIcon(b().kind)} size={steps(7)} />
        <View class="flex-1">
          <Text class="line-clamp-2 text-subheadline font-semibold text-foreground">
            {hostById(b().host) ? hostName(hostById(b().host)!) : ""} · {t("banner.text", { kind: t(`kind.${b().kind}`), title: what() })}
          </Text>
          <Text class="line-clamp-1 text-footnote text-muted-foreground">{sessions()[b().host]?.[b().session_id]?.title ?? ""}</Text>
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
      <If when={banner()}>
        <Banner />
      </If>
      <If when={toast()}>
        {(m) => (
          <View testID="toast" class="absolute bottom-10 self-center rounded-full bg-foreground px-4 py-2" style={{ marginBottom: "env(safe-area-inset-bottom)" }}>
            <Text class="text-label text-background">{m()}</Text>
          </View>
        )}
      </If>
    </View>
  );
}

mount(() => <Window id="main">{App}</Window>);
