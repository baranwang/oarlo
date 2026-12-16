import { signal, Text, View, Clipboard } from "nsh";
import { Application } from "nsh/desktop";
import { act, mode, notice, type Session, start, state } from "./state";

function Row(props: { children: any }) {
  return <View class="flex-row items-center gap-2">{props.children}</View>;
}

function Button(props: { label: string; onPress: () => void; primary?: boolean; testID?: string }) {
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class={`items-center rounded-md border px-3 py-1.5 active:opacity-60 ${props.primary ? "border-primary bg-primary" : "border-border"}`}
    >
      <Text class={`text-[13px] ${props.primary ? "text-primary-foreground" : "text-foreground"}`}>{props.label}</Text>
    </View>
  );
}

/** The QR code, one view per run of dark cells in each row. */
function Qr(props: { rows: string[] }) {
  const cell = 4;
  const runs = (row: string) => {
    const out: { start: number; len: number }[] = [];
    let i = 0;
    while (i < row.length) {
      if (row[i] === "1") {
        const s = i;
        while (row[i] === "1") i++;
        out.push({ start: s, len: i - s });
      } else i++;
    }
    return out;
  };
  const size = () => props.rows.length * cell;
  return (
    <View testID="qr" class="rounded-md bg-white p-2" style={{ alignSelf: "center" }}>
      <View style={{ width: size(), height: size() }}>
        <Each of={props.rows}>
          {(row, y) => (
            <Each of={runs(row())}>
              {(r) => (
                <View
                  style={{ position: "absolute", top: y() * cell, left: r().start * cell, width: r().len * cell, height: cell, backgroundColor: "#000" }}
                />
              )}
            </Each>
          )}
        </Each>
      </View>
    </View>
  );
}

const dot = (s: Session["status"]) => (s === "waiting" ? "bg-amber-500" : s === "working" ? "bg-green-500" : "bg-neutral-400");
const shortPath = (p: string) => p.replace(/^\/(Users|home)\/[^/]+/, "~");

export function Panel() {
  const atLogin = signal(false);
  void Application.launchAtLogin().then(atLogin.set, () => {});
  const toggleLogin = async () => {
    try {
      await Application.setLaunchAtLogin(!atLogin());
      atLogin.set(await Application.launchAtLogin());
    } catch (e) {
      notice.set({ text: String((e as Error)?.message ?? e), error: true });
    }
  };
  const st = () => state();
  const phones = () => st()?.status?.devices ?? 0;
  const headline = () =>
    !st()?.running
      ? mode() === "starting"
        ? "Starting the bridge…"
        : "The bridge is not running"
      : phones() > 0
        ? `Bridge running · ${phones()} device${phones() > 1 ? "s" : ""} online`
        : "Bridge running · no device online";
  const link = () => st()?.pairing?.link ?? "";
  return (
    <View class="flex-1 gap-3 bg-background p-4">
      <Row>
        <View class={`h-2 w-2 rounded-full ${st()?.running ? "bg-green-500" : "bg-neutral-400"}`} />
        <Text class="flex-1 text-[13px] font-semibold text-foreground">{headline()}</Text>
        <If when={!st()?.running && mode() !== "starting"}>
          <Button label="Start" primary onPress={() => void start()} testID="start" />
        </If>
      </Row>
      <If when={mode() === "external"}>
        <Text class="text-[11px] text-muted-foreground">Using the `oarlo daemon` started outside this app.</Text>
      </If>

      <If when={st()?.pairing}>
        {(p) => (
          <View class="gap-2">
            <Qr rows={p().qr} />
            <Text class="text-center text-[11px] text-muted-foreground">
              {p().routes.length > 0
                ? `Scan with the phone's camera, or enter an address and the code ${p().code}.`
                : "No local or private-network address: devices cannot reach this host yet."}
            </Text>
            <Each of={p().routes}>
              {(r) => <Text class="text-center font-mono text-[11px] text-muted-foreground">{r().url}</Text>}
            </Each>
            <Row>
              <Text testID="code" class="flex-1 font-mono text-[13px] text-foreground">{p().code}</Text>
              <Button label="Copy link" onPress={() => void Clipboard.writeText(link())} testID="copy" />
            </Row>
          </View>
        )}
      </If>

      <View class="gap-1">
        <Text class="text-[11px] font-semibold uppercase text-muted-foreground">Sessions</Text>
        <If when={(st()?.sessions.length ?? 0) > 0} else={<Text class="text-[12px] text-muted-foreground">No live sessions.</Text>}>
          <Each of={(st()?.sessions ?? []).slice(0, 6)} key={(s) => s.session_id}>
            {(s) => (
              <Row>
                <View class={`h-1.5 w-1.5 rounded-full ${dot(s().status)}`} />
                <Text class="line-clamp-1 flex-1 text-[12px] text-foreground">{s().title || shortPath(s().cwd)}</Text>
                <Text class="text-[11px] text-muted-foreground">{s().agent === "claude" ? "Claude" : "Codex"}</Text>
              </Row>
            )}
          </Each>
        </If>
      </View>

      <If when={(st()?.devices.length ?? 0) > 0}>
        <View class="gap-1">
          <Text class="text-[11px] font-semibold uppercase text-muted-foreground">Devices</Text>
          <Each of={st()?.devices ?? []} key={(d) => d.id}>
            {(d) => (
              <Row>
                <View class={`h-1.5 w-1.5 rounded-full ${d().online ? "bg-green-500" : "bg-neutral-400"}`} />
                <Text class="line-clamp-1 flex-1 text-[12px] text-foreground">{d().name}</Text>
                <Button label="Revoke" onPress={() => void act("revoke", { device: d().id }, `${d().name} can no longer connect.`)} testID={`revoke-${d().id}`} />
              </Row>
            )}
          </Each>
        </View>
      </If>

      <View class="gap-2 border-t border-border pt-3">
        <Row>
          <Text class="flex-1 text-[12px] text-foreground">Claude Code plugin</Text>
          <If when={st()?.plugin} else={<Button label="Install" onPress={() => void act("install", {}, "Plugin installed. New Claude sessions will show up here.")} testID="install" />}>
            <Text class="text-[12px] text-muted-foreground">Installed</Text>
          </If>
        </Row>
        <Row>
          <Text class="flex-1 text-[12px] text-foreground">ChatGPT desktop (Codex)</Text>
          <If when={st()?.chatgpt_private} else={<Text class="text-[12px] text-muted-foreground">Connected</Text>}>
            <Button label="Connect" onPress={() => void act("codex_desktop", {}, "ChatGPT reopened on the shared Codex server.")} testID="codex" />
          </If>
        </Row>
        <Row>
          <Text class="flex-1 text-[12px] text-foreground">Open at login</Text>
          <Button label={atLogin() ? "On" : "Off"} onPress={() => void toggleLogin()} testID="login" />
        </Row>
      </View>

      <If when={notice()}>{(n) => <Text class={`text-[11px] ${n().error ? "text-destructive" : "text-muted-foreground"}`}>{n().text}</Text>}</If>

      <Row>
        <Text class="flex-1 text-[11px] text-muted-foreground">Oarlo {st()?.status?.version ?? ""}</Text>
        <Button label="Quit" onPress={() => Application.quit()} testID="quit" />
      </Row>
    </View>
  );
}
