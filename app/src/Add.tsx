// Adding a host: the first-run welcome, the "Add host" page, the pairing checklist and its
// errors, and the "Connect to the Tailscale network" sheet. docs/design/mobile.md §2.1, §4.1, §4.6;
// Figma Mobile "Onboarding" and "连接 · 手机端".
import { Canvas, Clipboard, colorScheme, Image, nativeComponent, Scroll, signal, Text, View } from "nsh";
import { AlertDialog, Dialog, Input, Sheet } from "nsh/base";
import { Scanner } from "oarlo-app";
import { t } from "nsh/i18n";
import {
  type Check, checking, checkRoutes, confirmPairing, device, type PairError, pairing, parseLink, parseManual, reachable,
  type Route, startPairing, tailscaleSheet, toast,
} from "./hosts";
import lockupColor from "../assets/logo/lockup-color.svg";
import lockupDark from "../assets/logo/lockup-dark.svg";
import check from "../assets/icons/check-line.svg";
import { Brand, Button, Chevron, HostMark, Icon, Kubai, KubaiTaps, nav, Page, RouteIcon, routeHost, routeTitle, Section, Spinner, tapCounter, steps } from "./ui";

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
  if (far) return t("err.tunnel", { host: routeHost(far.url) });
  if (on.length > 0 && on.every((r) => r.type === "private")) return t("err.private");
  return t("err.lan");
}

/** The camera's QR scanner (app/ext/oarlo-app, iOS). */
const NativeScanner = nativeComponent<{}, { code: { value: string }; denied: null; unavailable: null }>("oarlo.scanner", { props: [], events: ["code", "denied", "unavailable"] });
const HAS_SCANNER = (() => {
  try {
    return Scanner.available();
  } catch {
    return false;
  }
})();

/** Scanning the pairing code: the camera fills the screen; a pairing link starts pairing, anything else says so. */
function ScanSheet(props: { open: boolean; onClose: () => void }) {
  const note = signal<string | null>(null);
  const found = (value: string) => {
    if (openLink(value)) props.onClose();
    else note.set(t("add.scan_not_oarlo"));
  };
  const blocked = (key: "add.scan_denied" | "add.scan_unavailable") => note.set(t(key));
  return (
    <Dialog open={props.open} animation="slide" class="flex-1 bg-black" onOpenChange={({ open }) => !open && props.onClose()}>
      <If when={props.open}>
        <View testID="scan-sheet" class="flex-1 bg-black">
          <NativeScanner class="flex-1" onCode={(e) => found(e.value)} onDenied={() => blocked("add.scan_denied")} onUnavailable={() => blocked("add.scan_unavailable")} />
          {/* The viewfinder: the camera dimmed round a 64-step square whose hole has the corners'
              radius (16), white corners on it, the hint under it. */}
          <Canvas
            class="pointer-events-none absolute inset-0"
            draw={(cx, { width, height }) => {
              const side = steps(64);
              cx.beginPath();
              cx.rect(0, 0, width, height);
              cx.roundRect((width - side) / 2, (height - side) / 2, side, side, steps(4));
              cx.fillStyle = "rgba(0, 0, 0, 0.5)";
              cx.fill("evenodd");
            }}
          />
          <View class="pointer-events-none absolute inset-0">
            <View class="flex-1" />
            <View class="flex-row justify-center">
              <View testID="scan-frame" class="h-64 w-64">
                <View class="absolute left-0 top-0 h-8 w-8 rounded-tl-2xl border-l-4 border-t-4 border-white" />
                <View class="absolute right-0 top-0 h-8 w-8 rounded-tr-2xl border-r-4 border-t-4 border-white" />
                <View class="absolute bottom-0 left-0 h-8 w-8 rounded-bl-2xl border-b-4 border-l-4 border-white" />
                <View class="absolute bottom-0 right-0 h-8 w-8 rounded-br-2xl border-b-4 border-r-4 border-white" />
              </View>
            </View>
            <View class="flex-1 items-center px-8 pt-6">
              <Text class="text-center text-subheadline text-white">{note() ?? t("add.scan_hint")}</Text>
            </View>
          </View>
          <View class="absolute bottom-0 left-0 right-0 items-center px-6 pb-12">
            {/* Over the camera: white text, as the system camera's own controls. */}
            <Text role="button" testID="scan-cancel" onPress={props.onClose} class="px-6 py-3 text-body font-semibold text-white active:opacity-60">
              {t("pair.cancel")}
            </Text>
          </View>
        </View>
      </If>
    </Dialog>
  );
}

/** The three ways to add a host. */
function Ways(props: { onManual: () => void }) {
  const error = signal<string | null>(null);
  const scanning = signal(false);
  // Without the in-app scanner (Android, the desktop's web build), the system camera opens the oarlo:// link.
  const scan = () =>
    HAS_SCANNER
      ? scanning.set(true)
      : void AlertDialog.show({ title: t("add.scan"), description: t("add.scan_how"), actions: [{ id: "ok", label: t("common.ok"), role: "cancel" }] });
  const paste = async () => {
    const text = (await Clipboard.readText().catch(() => null)) ?? "";
    error.set(openLink(text) ? null : t("add.paste_bad"));
  };
  return (
    <View class="gap-3">
      <Button label={t("add.scan")} primary onPress={scan} testID="scan" />
      <Button label={t("add.paste")} onPress={() => void paste()} testID="paste" />
      <Button label={t("add.manual")} plain onPress={props.onManual} testID="manual" />
      <If when={error()}>{(e) => <Text class="text-center text-footnote text-destructive">{e()}</Text>}</If>
      <ScanSheet open={scanning()} onClose={() => scanning.set(false)} />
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
    <View class="gap-4">
      <Section title={t("add.address")} footer={t("add.address_help")}>
        <Input
          testID="address"
          value={address()}
          onChange={({ value }) => address.set(value)}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder="192.168.1.20:7600"
          class="px-4 py-3 font-mono text-body text-foreground"
        />
      </Section>
      <Section title={t("add.code")} footer={t("add.code_help")}>
        <Input
          testID="code"
          value={code()}
          onChange={({ value }) => code.set(value)}
          keyboardType="number-pad"
          maxLength={6}
          placeholder="123456"
          class="px-4 py-3 text-center font-mono text-title-1 tracking-widest text-foreground"
        />
      </Section>
      <If when={error()}>{(e) => <Text class="px-9 text-footnote text-destructive">{e()}</Text>}</If>
      <View class="px-5">
        <Button label={t("add.continue")} primary disabled={!address().trim() || code().trim().length !== 6} onPress={submit} testID="continue" />
      </View>
    </View>
  );
}

/** One route on the confirm page: a spinner, a check, "Connect…" or "Can't connect". */
function RouteCheckRow(props: { route: Route; check: Check; last: boolean }) {
  const r = () => props.route;
  const isPrivate = () => r().type === "private";
  const detail = () => {
    const c = props.check;
    if (c === "ok") return isPrivate() ? `${routeHost(r().url)} · ${t("pair.via_vpn")}` : routeHost(r().url);
    if (c === "checking") return routeHost(r().url);
    if (c === "identity") return t("pair.not_this_host");
    if (isPrivate()) return pairing()?.away ? t("pair.check_on_return") : t("pair.not_on_tailscale");
    if (r().type === "lan") return t("pair.not_same_network");
    return t("pair.no_answer");
  };
  return (
    <View testID={`check-${r().url}`} class="flex-row items-center gap-3 px-4 py-3">
      <View class="h-9 w-9 items-center justify-center">
        <RouteIcon route={r()} size={steps(10)} />
      </View>
      <View class="flex-1 ">
        <Text class="text-body text-foreground">{routeTitle(r())}</Text>
        <Text class="line-clamp-1 text-footnote text-muted-foreground">{detail()}</Text>
      </View>
      <If when={props.check === "checking"}>
        <Spinner />
      </If>
      <If when={props.check === "ok"}>
        <Icon src={check} class="h-6 w-6 tint-success" />
      </If>
      <If when={props.check === "fail" || props.check === "identity"}>
        <If when={isPrivate() && props.check === "fail"} else={<Text class="text-subheadline text-muted-foreground">{t("pair.cant_connect")}</Text>}>
          <Button small label={t("pair.connect")} onPress={() => tailscaleSheet.set({ host: pairing()?.invite.name || t("pair.this_host") })} testID="connect-tailscale" />
        </If>
      </If>
      <If when={!props.last}>
        <View class="absolute bottom-0 left-16 right-0 h-px bg-border" />
      </If>
    </View>
  );
}

/** Confirm (the route checklist), connecting, error: shown over everything while `pairing()` is set. */
export function Pairing() {
  const p = () => pairing()!;
  const name = () => p().invite.name || t("pair.this_host");
  const kind = () => ({ mac: "Mac", linux: "Linux", server: t("pair.kind_server"), windows: "Windows" } as Record<string, string>)[p().invite.kind ?? ""] ?? "";
  const none = () => !checking() && reachable().length === 0;
  const done = (id: string | null) => {
    if (id) nav.popToRoot();
  };
  const footer = () =>
    checking()
      ? undefined
      : none()
        ? t("pair.need_one")
        : p().invite.routes.some((r) => r.type === "private" && p().checks[r.url] === "fail")
          ? t("pair.tailscale_later")
          : undefined;
  return (
    <View testID="pairing" class="flex-1 bg-background" style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      <If when={p().stage !== "error"}>
        <View class="flex-1 gap-8 pt-24">
          <View class="items-center gap-1 px-5">
            <HostMark kind={p().invite.kind ?? "mac"} large />
            <Text class="mt-3 text-center text-title-2 font-semibold text-foreground">{t("pair.confirm", { name: name() })}</Text>
            <If when={kind()}>
              <Text class="text-subheadline text-muted-foreground">{kind()}</Text>
            </If>
          </View>
          <Section title={t("detail.routes")} footer={footer()}>
            <Each of={p().invite.routes} key={(r) => r.url}>
              {(r, i) => <RouteCheckRow route={r()} check={p().checks[r().url] ?? "checking"} last={i() === p().invite.routes.length - 1} />}
            </Each>
          </Section>
        </View>
        <View class="gap-3 px-5 pb-4">
          <If
            when={none()}
            else={
              <Button
                label={checking() ? t("pair.checking") : p().stage === "connecting" ? t("pair.connecting", { name: name() }) : t("pair.pair")}
                primary
                disabled={checking()}
                loading={p().stage === "connecting"}
                onPress={() => void confirmPairing().then(done)}
                testID="confirm-pair"
              />
            }
          >
            <Button label={t("pair.check_again")} primary onPress={() => void checkRoutes()} testID="check-again" />
          </If>
          <Button label={t("pair.cancel")} onPress={() => pairing.set(null)} testID="cancel-pair" />
        </View>
      </If>
      <If when={p().stage === "error"}>
        <View class="flex-1 items-center justify-center gap-3 px-8">
          <Kubai name={p().error === "bad_code" ? "keyboard" : p().error === "identity" ? "shield-alert" : "wifi-off"} size={steps(16)} />
          <Text class="text-center text-title-2 font-semibold text-foreground">
            {p().error === "identity" ? t("err.identity_title") : p().error === "bad_code" ? t("err.bad_code_title") : t("pair.cant_reach", { name: name() })}
          </Text>
          <Text testID="pair-error" class="text-center text-subheadline text-muted-foreground">
            {p().error === "identity" ? t("err.identity_body") : failureText(p().error!, p().invite.routes)}
          </Text>
        </View>
        <View class="gap-3 px-5 pb-4">
          <Button label={t("pair.retry")} primary onPress={() => void checkRoutes()} testID="retry-pair" />
          <Button label={t("pair.other_way")} onPress={() => pairing.set(null)} testID="other-way" />
        </View>
      </If>
    </View>
  );
}

/** First run: no host yet. */
export function Welcome() {
  const manual = signal(false);
  return (
    <View testID="welcome" class="flex-1 bg-background" style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      <If
        when={manual()}
        else={
          <>
            <View class="flex-1 gap-2 px-5 pt-32">
              {/* The whole logo (the "oarlo" lockup), not the app icon. */}
              <Image src={colorScheme() === "dark" ? lockupDark : lockupColor} accessibilityLabel="Oarlo" class="h-16 w-44" style={{ objectFit: "contain", objectPosition: "left" }} />
              <Text class="text-body text-muted-foreground">{t("welcome.intro")}</Text>
            </View>
            <View class="gap-3 px-5 pb-4">
              <Text class="text-center text-footnote text-muted-foreground">{t("welcome.hint")}</Text>
              <Ways onManual={() => manual.set(true)} />
            </View>
          </>
        }
      >
        <View class="h-14 flex-row items-center px-4">
          <Button label={t("pair.other_way")} plain small onPress={() => manual.set(false)} />
        </View>
        <Text class="px-5 pb-4 text-large-title font-bold text-foreground">{t("add.manual")}</Text>
        <Manual />
      </If>
    </View>
  );
}

/** "Add host" from the Hosts page. */
export function AddHost() {
  const manual = signal(false);
  return (
    <Page title={manual() ? t("add.manual") : t("add.title")} large testID="add-host">
      <Scroll class="flex-1" contentClass="gap-6 pt-2 pb-10" keyboardDismissMode="interactive">
        <Text class="px-5 text-subheadline text-muted-foreground">{t("add.hint")}</Text>
        <If when={manual()} else={<View class="px-5"><Ways onManual={() => manual.set(true)} /></View>}>
          <Manual />
        </If>
      </Scroll>
    </Page>
  );
}

/** A choice in the Tailscale sheet: an icon, a title, what it means, a chevron. */
function Choice(props: { icon: any; title: string; detail: string; onPress: () => void; testID: string }) {
  const { taps, tapped } = tapCounter();
  return (
    <View role="button" testID={props.testID} accessibilityLabel={props.title} onPress={tapped(() => props.onPress())} class="flex-row items-center gap-3 rounded-3xl bg-secondary px-4 py-4 active:opacity-70">
      <KubaiTaps.Provider value={taps}>{props.icon}</KubaiTaps.Provider>
      <View class="flex-1 ">
        <Text class="text-body text-foreground">{props.title}</Text>
        <Text class="text-footnote text-muted-foreground">{props.detail}</Text>
      </View>
      <Chevron />
    </View>
  );
}

/**
 * "Connect to the Tailscale network": the same sheet from the confirm page, the home banner
 * and a host's Tailscale route. Oarlo doesn't care which tool connects the phone, only that
 * the route answers; coming back to the app checks again.
 */
export function TailscaleSheet() {
  const step = signal<"choose" | "signin">("choose");
  const close = () => {
    tailscaleSheet.set(null);
    step.set("choose");
  };
  const useTool = () => {
    pairing.update((p) => (p ? { ...p, away: true } : p));
    close();
  };
  const signIn = () =>
    // Not built yet: Oarlo's own Tailscale node (an embedded tsnet) — see the PR's open items.
    void AlertDialog.show({ title: t("ts.signin_unavailable_title"), description: t("ts.signin_unavailable"), actions: [{ id: "ok", label: t("common.ok"), role: "cancel" }] });
  return (
    <Sheet open={!!tailscaleSheet()} side="bottom" grabber onOpenChange={({ open }) => !open && close()} popupClass="rounded-t-4xl bg-background">
      <View testID="tailscale-sheet" class="gap-3 px-5 pb-8 pt-4" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <If when={step() === "choose"}>
          <Text class="text-center text-title-3 font-semibold text-foreground">{t("ts.title")}</Text>
          <Text class="pb-2 text-center text-footnote text-muted-foreground">{t("ts.why", { host: tailscaleSheet()?.host ?? "" })}</Text>
          <Choice icon={<Kubai name="shield" />} title={t("ts.use_tool")} detail={t("ts.use_tool_detail")} onPress={useTool} testID="ts-use-tool" />
          <Choice icon={<Brand name="tailscale" />} title={t("ts.signin")} detail={t("ts.signin_detail")} onPress={() => step.set("signin")} testID="ts-signin" />
          <Button label={t("ts.later")} plain onPress={close} testID="ts-later" />
        </If>
        <If when={step() === "signin"}>
          <View class="items-center pb-2">
            <Brand name="tailscale" size={steps(16)} />
          </View>
          <Text class="text-center text-title-2 font-semibold text-foreground">{t("ts.signin")}</Text>
          <View class="gap-2 pb-2">
            <Text class="text-subheadline text-foreground">• {t("ts.signin_point1", { device: device()?.name ?? "" })}</Text>
            <Text class="text-subheadline text-foreground">• {t("ts.signin_point2")}</Text>
            <Text class="text-subheadline text-foreground">• {t("ts.signin_point3")}</Text>
          </View>
          <Button label={t("ts.signin_button")} primary onPress={signIn} testID="ts-signin-button" />
          <Button label={t("pair.cancel")} plain onPress={() => step.set("choose")} />
        </If>
      </View>
    </Sheet>
  );
}
