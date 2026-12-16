// Adding a host: the first-run welcome, the "Add host" page, and the pairing steps
// (confirm, connecting, error). docs/design/mobile.md §4.1, §4.6.
import { Clipboard, signal, Text, View } from "nsh";
import { AlertDialog, Input } from "nsh/base";
import { t } from "nsh/i18n";
import { confirmPairing, type PairError, pairing, parseLink, parseManual, type Route, startPairing, toast } from "./hosts";
import { Button, nav, Page, routeTypeText } from "./ui";

/** Opens a pairing link (from the camera, a paste or a tap). */
export function openLink(text: string): boolean {
  const invite = parseLink(text);
  if (!invite) return false;
  const known = startPairing(invite);
  if (known) toast.set(t("hosts.updated", { name: known }));
  return true;
}

/** The message for a failure, by its cause and the routes that were tried. */
export function failureText(e: PairError, routes: Route[]): string {
  switch (e) {
    case "identity":
      return `${t("err.identity_title")}. ${t("err.identity_body")}`;
    case "revoked":
      return t("err.revoked");
    case "bad_code":
      return t("err.bad_code");
    case "insecure":
      return t("err.insecure");
    case "bad_address":
      return t("add.bad_address");
  }
  const on = routes.filter((r) => !r.off);
  const far = on.find((r) => r.type === "tunnel" || r.type === "public");
  if (far) return t("err.tunnel", { host: far.url.replace(/^\w+:\/\//, "").split(/[/:]/)[0] });
  if (on.length > 0 && on.every((r) => r.type === "private")) return t("err.private");
  return t("err.lan");
}

/** The three ways to add a host. */
function Ways(props: { onManual: () => void }) {
  const error = signal<string | null>(null);
  const scan = () =>
    // shortcut: no in-app scanner yet (nsh-extra's Camera takes photos, not codes); the system camera opens the oarlo:// link.
    void AlertDialog.show({ title: t("add.scan"), description: t("add.scan_how"), actions: [{ id: "ok", label: "OK", role: "cancel" }] });
  const paste = async () => {
    const text = (await Clipboard.readText().catch(() => null)) ?? "";
    error.set(openLink(text) ? null : t("add.paste_bad"));
  };
  return (
    <View class="gap-3">
      <Button label={t("add.scan")} primary onPress={scan} testID="scan" />
      <Button label={t("add.paste")} onPress={() => void paste()} testID="paste" />
      <Text role="button" testID="manual" onPress={props.onManual} class="self-center py-2 text-[15px] text-primary active:opacity-60">
        {t("add.manual")}
      </Text>
      <If when={error()}>{(e) => <Text class="text-center text-[13px] text-destructive">{e()}</Text>}</If>
    </View>
  );
}

function Manual() {
  const address = signal("");
  const code = signal("");
  const error = signal<string | null>(null);
  const submit = () => {
    const r = parseManual(address(), code());
    if (typeof r === "string") return error.set(failureText(r, []));
    error.set(null);
    startPairing(r);
  };
  return (
    <View class="gap-3">
      <View class="gap-1">
        <Text class="text-[13px] text-muted-foreground">{t("add.address")}</Text>
        <Input testID="address" value={address()} onChange={({ value }) => address.set(value)} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="192.168.1.20:7600" class="rounded-xl border border-border bg-card px-3 py-2 text-[16px] text-foreground" />
        <Text class="text-[12px] text-muted-foreground">{t("add.address_help")}</Text>
      </View>
      <View class="gap-1">
        <Text class="text-[13px] text-muted-foreground">{t("add.code")}</Text>
        <Input testID="code" value={code()} onChange={({ value }) => code.set(value)} keyboardType="number-pad" maxLength={6} placeholder="123456" class="rounded-xl border border-border bg-card px-3 py-2 font-mono text-[16px] text-foreground" />
        <Text class="text-[12px] text-muted-foreground">{t("add.code_help")}</Text>
      </View>
      <If when={error()}>{(e) => <Text class="text-[13px] text-destructive">{e()}</Text>}</If>
      <Button label={t("add.continue")} primary disabled={!address().trim() || code().trim().length !== 6} onPress={submit} testID="continue" />
    </View>
  );
}

/** Confirm, connecting, error: shown over everything while `pairing()` is set. */
export function Pairing() {
  const p = () => pairing()!;
  const name = () => p().invite.name || t("pair.this_host");
  const routes = () => [...new Set(p().invite.routes.map((r) => r.label || routeTypeText(r.type)))].join(" · ");
  const done = (id: string | null) => {
    if (id) nav.popToRoot();
  };
  return (
    <View testID="pairing" class="flex-1 justify-center gap-4 bg-background p-6">
      <If when={p().stage === "confirm"}>
        <Text class="text-center text-[22px] font-semibold text-foreground">{t("pair.confirm", { name: name() })}</Text>
        <Text class="text-center text-[15px] text-muted-foreground">{t("pair.routes", { routes: routes() })}</Text>
        <Button label={t("pair.pair")} primary onPress={() => void confirmPairing().then(done)} testID="confirm-pair" />
        <Button label={t("pair.cancel")} onPress={() => pairing.set(null)} testID="cancel-pair" />
      </If>
      <If when={p().stage === "connecting"}>
        <Text class="text-center text-[17px] text-foreground">{t("pair.connecting", { name: name() })}</Text>
        <Text class="text-center font-mono text-[12px] text-muted-foreground">{p().trying ?? ""}</Text>
      </If>
      <If when={p().stage === "error"}>
        <Text class="text-center text-[22px] font-semibold text-foreground">
          {p().error === "identity" ? t("err.identity_title") : t("pair.cant_reach", { name: name() })}
        </Text>
        <Text testID="pair-error" class="text-center text-[15px] text-muted-foreground">
          {p().error === "identity" ? t("err.identity_body") : failureText(p().error!, p().invite.routes)}
        </Text>
        <Button label={t("pair.retry")} primary onPress={() => void confirmPairing().then(done)} testID="retry-pair" />
        <Button label={t("pair.other_way")} onPress={() => pairing.set(null)} testID="other-way" />
      </If>
    </View>
  );
}

/** First run: no host yet. */
export function Welcome() {
  const manual = signal(false);
  return (
    <View testID="welcome" class="flex-1 justify-center gap-6 bg-background p-6">
      <View class="gap-2">
        <Text class="text-center text-[34px] font-bold text-foreground">{t("app.title")}</Text>
        <Text class="text-center text-[17px] text-muted-foreground">{t("welcome.intro")}</Text>
      </View>
      <If when={manual()} else={<Ways onManual={() => manual.set(true)} />}>
        <Manual />
        <Text role="button" onPress={() => manual.set(false)} class="self-center py-2 text-[15px] text-primary active:opacity-60">
          {t("pair.other_way")}
        </Text>
      </If>
      <Text class="text-center text-[13px] text-muted-foreground">{t("welcome.hint")}</Text>
    </View>
  );
}

/** "Add host" from the Hosts page. */
export function AddHost() {
  const manual = signal(false);
  return (
    <Page title={t("add.title")} testID="add-host">
      <View class="gap-6 p-5">
        <Text class="text-[15px] text-muted-foreground">{t("add.hint")}</Text>
        <If when={manual()} else={<Ways onManual={() => manual.set(true)} />}>
          <Manual />
        </If>
      </View>
    </Page>
  );
}
