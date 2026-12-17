// Routes: one flat list in trying order, Tailscale set-up, adding a private-network address, a
// public address or a tunnel. docs/design/desktop.md §5.3; Figma Desktop "连接 · 主机端" (185:12261),
// Route Row 148:390, Choice Card 190:13725, the setup sheets (420 wide).
import { cleanup, effect, openUrl, signal, Text, View } from "nsh";
import { AlertDialog, Input } from "nsh/base";
import { Menu } from "nsh/desktop";
import { t } from "nsh/i18n";
import { act, request, state, tailscaleRoute, type Route } from "./state";
import {
  Brand, Button, CheckMark, ChoiceCard, Chevron, Dot, FormRow, Group, HostIcon, Kubai, Link, ListRow, MONO, PageHeader, Popup,
  ProblemRow, RouteIcon, routeAddress, routeTitle, routeTypeText, Sheet, SheetWindow, Spinner, Toggle, below, type Tone,
} from "./ui";

type Panel = null | "tailscale" | "private" | "public" | "tunnel" | "ponte" | "detail";
export const panel = signal<Panel>(null);
/** The route the detail sheet shows. */
const detailUrl = signal<string | null>(null);

const STATE_TONE: Record<Route["state"], Tone> = { in_use: "live", available: "success", unreachable: "destructive", off: "hollow" };

/** "私有网络 · 通过 Surge" beside a Tailscale route; the type beside other named routes. */
function note(r: Route): string | undefined {
  if (r.label === "Tailscale") return `${routeTypeText("private")} · ${r.source ? t("routes.via", { app: r.source }) : t("routes.via_this_mac")}`;
  if (r.label && r.label !== "This computer" && r.type !== "tunnel") return routeTypeText(r.type);
  return undefined;
}

/** Why a route can't be reached, in words (Route Row, Unreachable: the reason under it). */
function reason(r: Route): string {
  if (r.reason === "cloudflared_missing") return t("problem.cloudflared_missing");
  if (r.type === "tunnel") return t("problem.tunnel_down");
  if (r.type === "lan") return t("routes.reason_lan");
  if (r.type === "private") return t("routes.reason_private");
  return t("routes.reason_public");
}

async function move(url: string, by: number) {
  const urls = (state()?.routes ?? []).map((r) => r.url);
  const i = urls.indexOf(url);
  const j = i + by;
  if (i < 0 || j < 0 || j >= urls.length) return;
  [urls[i], urls[j]] = [urls[j], urls[i]];
  await act("route_order", { urls });
}

async function removeRoute(r: Route) {
  const yes = await AlertDialog.show({
    title: t("routes.remove"),
    description: routeAddress(r.url),
    actions: [
      { id: "cancel", label: t("common.cancel"), role: "cancel" },
      { id: "ok", label: t("common.remove"), role: "destructive" },
    ],
  });
  if (yes.action === "ok") await act(r.type === "tunnel" ? "tunnel_remove" : "route_remove", { url: r.url });
}

/** Route Row (148:390): icon, name and note, address (mono 12/16), status dot and word, then a switch or a chevron. */
function RouteRow(props: { r: Route; compact?: boolean; last: boolean; onOpen?: () => void }) {
  const r = () => props.r;
  const opens = () => !!props.onOpen;
  return (
    <ListRow
      testID={`route-${r().url}`}
      label={routeTitle(r())}
      last={props.last}
      onPress={props.onOpen}
      icon={(h) => <RouteIcon route={r()} size={28} hover={h} dim={r().off} />}
      below={
        <If when={r().state === "unreachable" && !props.compact}>
          <View class="pb-2.5 pl-12 pr-3.5">
            <ProblemRow text={reason(r())} action={t("common.check_again")} onAction={() => void act(r().type === "tunnel" ? "tunnel_check" : "route_test", { url: r().url, wait: 10 })} />
          </View>
        </If>
      }
    >
      <Text class={`text-[13px] leading-[18px] ${r().off ? "text-text-secondary" : "text-foreground"}`}>{routeTitle(r())}</Text>
      <If when={note(r())}>
        <Text class="text-[11px] leading-[14px] text-text-tertiary">{note(r())}</Text>
      </If>
      <View class="flex-1" />
      <Text class="text-[12px] leading-4 text-text-secondary" style={MONO}>
        {routeAddress(r().url)}
      </Text>
      <View class="flex-row items-center gap-[5px]">
        <Dot tone={STATE_TONE[r().state]} size={7} />
        <Text class={`text-[13px] leading-[18px] ${r().state === "unreachable" ? "text-destructive" : "text-text-secondary"}`}>{t(`rstate.${r().state}`)}</Text>
      </View>
      <If when={!props.compact && !opens()}>
        <Toggle on={!r().off} label={routeTitle(r())} testID={`toggle-${r().url}`} onChange={(on) => void act("route_set", { url: r().url, off: !on })} />
      </If>
      <If when={opens()}>
        <Chevron />
      </If>
    </ListRow>
  );
}

/**
 * The route rows in trying order. On the Routes page a Tailscale route opens its details (as
 * Figma's), the others carry a switch; right-click moves or removes a route. The Tailscale row
 * that isn't set up yet is a plain row with "设置…" — not a problem. `compact` (overview, first run)
 * leaves out switches, reasons and ordering.
 */
export function RouteRows(props: { compact?: boolean; onOpen?: (r: Route) => void }) {
  const routes = () => state()?.routes ?? [];
  const noTailscale = () => !tailscaleRoute();
  const count = () => routes().length + (noTailscale() ? 1 : 0);
  const opener = (r: Route) => (props.compact ? (props.onOpen ? () => props.onOpen!(r) : undefined) : r.label === "Tailscale" ? () => props.onOpen?.(r) : undefined);
  return (
    <>
      <Each of={routes()} key={(r) => r.url}>
        {(r, i) => {
          const row = <RouteRow r={r()} compact={props.compact} last={i() === count() - 1} onOpen={opener(r())} />;
          return (
            <If when={!props.compact} else={row}>
              <View
                onContextMenu={(e) =>
                  void Menu.popup(
                    [
                      { label: t("routes.move_up"), disabled: i() === 0, onSelect: () => void move(r().url, -1) },
                      { label: t("routes.move_down"), disabled: i() === routes().length - 1, onSelect: () => void move(r().url, 1) },
                      (r().manual || r().type === "tunnel") && { type: "separator" as const },
                      (r().manual || r().type === "tunnel") && { label: t("routes.remove"), onSelect: () => void removeRoute(r()) },
                    ],
                    e.pagePosition,
                  )
                }
              >
                {row}
              </View>
            </If>
          );
        }}
      </Each>
      <If when={noTailscale()}>
        <ListRow testID="tailscale-not-set-up" label="Tailscale" last icon={() => <View class="opacity-55"><Brand name="tailscale" size={28} /></View>}>
          <Text class="text-[13px] leading-[18px] text-text-secondary">Tailscale</Text>
          <Text class="line-clamp-1 flex-1 text-[11px] leading-[14px] text-text-tertiary">{t("ts.not_set_up")}</Text>
          <If when={!props.compact}>
            <Button label={t("ts.set_up")} onPress={() => panel.set("tailscale")} testID="tailscale-set-up" />
          </If>
        </ListRow>
      </If>
    </>
  );
}

export function RoutesPage() {
  return (
    <>
      <PageHeader
        title={t("nav.routes")}
        right={
          <Button
            label={t("routes.add")}
            onPress={(e) => void Menu.popup((["private", "ponte", "tunnel", "public"] as const).map((k) => ({ label: t(`routes.add_${k}`), onSelect: () => panel.set(k) })), below(e))}
            testID="add-route"
          />
        }
      />
      <View class="flex-1 gap-1.5 px-6 pb-6 pt-2">
        <Group testID="route-list">
          <RouteRows
            onOpen={(r) => {
              detailUrl.set(r.url);
              panel.set("detail");
            }}
          />
        </Group>
        <Text class="px-1 pt-1.5 text-[11px] leading-[14px] text-text-secondary">{t("routes.help")}</Text>
      </View>
      <SheetWindow id="route-sheet" open={!!panel()} onClose={() => panel.set(null)} width={420}>
        {() => (
          <>
            <If when={panel() === "tailscale"}>
              <TailscaleSheet />
            </If>
            <If when={panel() === "private" || panel() === "public"}>
              <AddressSheet kind={panel() as "private" | "public"} />
            </If>
            <If when={panel() === "tunnel"}>
              <TunnelSheet />
            </If>
            <If when={panel() === "ponte"}>
              <PonteSheet />
            </If>
            <If when={panel() === "detail"}>
              <RouteDetail />
            </If>
          </>
        )}
      </SheetWindow>
    </>
  );
}

/** A text field in a sheet's form row (macOS: 22 tall, 5 radius, a hairline border); mono for addresses and tokens. */
function Field(props: { value: string; onChange: (v: string) => void; placeholder?: string; testID?: string; masked?: boolean; width?: number }) {
  return (
    <Input
      testID={props.testID}
      value={props.value}
      onChange={({ value }) => props.onChange(value)}
      placeholder={props.placeholder}
      masked={props.masked}
      autoCapitalize="none"
      autoCorrect={false}
      class="h-[22px] rounded-[5px] border border-edge bg-surface px-1.5 text-[12px] text-foreground"
      style={{ ...MONO, width: props.width ?? 220 }}
    />
  );
}

const Cancel = () => <Button label={t("common.cancel")} onPress={() => panel.set(null)} />;
const Spacer = () => <View class="flex-1" />;

/** "接入 Tailscale": already uses Tailscale or Surge (keeps checking, closes once found), or sign in inside Oarlo. */
function TailscaleSheet() {
  const choice = signal<"already" | "signin">("already");
  const found = () => tailscaleRoute();
  // The bridge sees Tailscale by this Mac's network interface on the tailnet. An app that runs
  // Tailscale inside itself gives the system no such interface: after a while, say so and point
  // to entering the address by hand rather than checking forever.
  const gaveUp = signal(false);
  const wait = setTimeout(() => gaveUp.set(true), 10000);
  cleanup(() => clearTimeout(wait));
  effect(() => {
    if (!found() || choice() !== "already") return;
    const timer = setTimeout(() => panel.set(null), 1200);
    cleanup(() => clearTimeout(timer));
  });
  const signIn = () =>
    // Not built yet: an embedded Tailscale node for Oarlo (see the PR's open items).
    void AlertDialog.show({ title: t("ts.signin"), description: t("ts.signin_unavailable"), actions: [{ id: "ok", label: t("common.ok"), role: "cancel" }] });
  return (
    <Sheet
      testID="tailscale-panel"
      title={t("ts.title")}
      intro={t("ts.intro")}
      footer={
        <>
          <Button label={t("ts.manual")} kind={gaveUp() && !found() ? "prominent" : "bordered"} onPress={() => panel.set("private")} />
          <Spacer />
          <Cancel />
          <If when={choice() === "signin"} else={<Button label={t("common.done")} kind="prominent" disabled={!found()} onPress={() => panel.set(null)} />}>
            <Button label={t("ts.signin_button")} kind="prominent" onPress={signIn} testID="ts-signin-button" />
          </If>
        </>
      }
    >
      <ChoiceCard
        testID="ts-already"
        on={choice() === "already"}
        onPress={() => choice.set("already")}
        icon={(h) => <HostIcon kind="mac" size={28} hover={h} />}
        title={t("ts.already")}
        detail={t("ts.already_detail")}
        status={
          choice() === "already" ? (
            <>
              <If when={found()} else={<If when={!gaveUp()}><Spinner /></If>}>
                <CheckMark />
              </If>
              <Text class="flex-1 text-[11px] text-text-secondary">
                {found() ? t("ts.found", { address: routeAddress(found()!.url) }) : gaveUp() ? t("ts.not_seen") : t("ts.checking")}
              </Text>
            </>
          ) : undefined
        }
      />
      <ChoiceCard
        testID="ts-signin"
        on={choice() === "signin"}
        onPress={() => choice.set("signin")}
        icon={() => <Brand name="tailscale" size={28} />}
        title={t("ts.signin")}
        detail={t("ts.signin_detail")}
      />
    </Sheet>
  );
}

/** A private-network address (ws:// is fine there) or a public address (wss:// only). */
function AddressSheet(props: { kind: "private" | "public" }) {
  const address = signal("");
  const error = signal<string | null>(null);
  const tested = signal<boolean | null>(null);
  const busy = signal(false);
  const port = () => state()?.status?.port ?? 7600;
  const url = () => {
    let a = address().trim().replace(/\/+$/, "");
    if (/^https:\/\//i.test(a)) a = "wss://" + a.slice(8);
    else if (/^http:\/\//i.test(a)) a = "ws://" + a.slice(7);
    else if (!/^wss?:\/\//i.test(a)) a = (props.kind === "public" ? "wss://" : "ws://") + a;
    if (props.kind === "private" && !/:\d+$/.test(a.replace(/^\w+:\/\//, "").split("/")[0])) a += `:${port()}`;
    return a;
  };
  const insecure = () => props.kind === "public" && /^(ws|http):\/\//i.test(address().trim());
  const test = async () => {
    busy.set(true);
    try {
      tested.set((await request("route_test", { url: url() })).ok);
    } catch {
      tested.set(false);
    }
    busy.set(false);
  };
  const add = async () => {
    if (insecure()) return error.set(t("public.insecure"));
    const e = await act("route_add", { url: url(), public: props.kind === "public" });
    if (e) return error.set(e.includes("wss") ? t("public.insecure") : e);
    panel.set(null);
  };
  return (
    <Sheet
      testID={`${props.kind}-panel`}
      title={props.kind === "public" ? t("public.title") : t("private.title")}
      intro={props.kind === "public" ? t("public.help", { port: port() }) : t("private.help")}
      footer={
        <>
          <Button label={t("common.test")} loading={busy()} disabled={!address().trim() || insecure()} onPress={() => void test()} testID="route-test" />
          <Spacer />
          <Cancel />
          <Button label={t("common.add")} kind="prominent" disabled={!address().trim() || insecure()} onPress={() => void add()} testID="route-add" />
        </>
      }
    >
      <Group>
        <FormRow label={t("add.type")} right={<Text class="text-[13px] leading-[18px] text-text-secondary">{routeTypeText(props.kind)}</Text>} />
        <FormRow
          label={t("add.address")}
          right={
            <Field
              testID="route-address"
              value={address()}
              onChange={(v) => {
                address.set(v);
                tested.set(null);
                error.set(null);
              }}
              placeholder={props.kind === "public" ? "https://oarlo.example.com" : "10.147.17.3"}
            />
          }
          last
        />
      </Group>
      <If when={error() || insecure()}>
        <Text class="-mt-1.5 text-[11px] text-destructive">{error() ?? t("public.insecure")}</Text>
      </If>
      <If when={tested() !== null}>
        <Text class={`-mt-1.5 text-[11px] ${tested() ? "text-success" : "text-destructive"}`}>{tested() ? t("test.ok") : t("test.fail")}</Text>
      </If>
    </Sheet>
  );
}

/**
 * Surge Ponte: the user's devices that run Surge under the same iCloud account reach this Mac at
 * `<ponte name>.sgponte`, from any network, end to end encrypted. Oarlo only needs the name the user
 * gave this Mac in Surge's Ponte settings; it reads nothing of Surge's.
 */
function PonteSheet() {
  const name = signal("");
  const error = signal<string | null>(null);
  const tested = signal<boolean | null>(null);
  const busy = signal(false);
  const clean = () => name().trim().replace(/\.sgponte$/i, "").toLowerCase();
  const valid = () => /^[a-z0-9_-]+$/.test(clean());
  const url = () => `ws://${clean()}.sgponte:${state()?.status?.port ?? 7600}`;
  const test = async () => {
    busy.set(true);
    try {
      tested.set((await request("route_test", { url: url() })).ok);
    } catch {
      tested.set(false);
    }
    busy.set(false);
  };
  const add = async () => {
    const e = await act("route_add", { url: url(), public: false });
    if (e) return error.set(e);
    panel.set(null);
  };
  return (
    <Sheet
      testID="ponte-panel"
      title={t("ponte.title")}
      intro={t("ponte.intro")}
      footer={
        <>
          <Button label={t("common.test")} loading={busy()} disabled={!valid()} onPress={() => void test()} testID="ponte-test" />
          <Spacer />
          <Cancel />
          <Button label={t("common.add")} kind="prominent" disabled={!valid()} onPress={() => void add()} testID="ponte-add" />
        </>
      }
    >
      <Group>
        <FormRow
          label={t("ponte.name")}
          description={t("ponte.name_help")}
          right={
            <Field
              testID="ponte-name"
              value={name()}
              onChange={(v) => {
                name.set(v);
                tested.set(null);
                error.set(null);
              }}
              placeholder="MyMac"
              width={160}
            />
          }
          last
        />
      </Group>
      <If when={valid()}>
        <Text class="-mt-1.5 text-[11px] text-text-secondary">
          {t("tunnel.address_label")} <Text style={MONO}>{routeAddress(url())}</Text>
        </Text>
      </If>
      <If when={tested() !== null}>
        <Text class={`-mt-1.5 text-[11px] ${tested() ? "text-success" : "text-text-secondary"}`}>{tested() ? t("test.ok") : t("ponte.test_fail")}</Text>
      </If>
      <If when={error()}>
        <Text class="-mt-1.5 text-[11px] text-destructive">{error()}</Text>
      </If>
    </Sheet>
  );
}

type Zone = { id: string; name: string; account: string };
const TOKEN_LINK =
  "https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22argotunnel%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22dns%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22zone%22%2C%22type%22%3A%22read%22%7D%5D&accountId=%2A&zoneId=all&name=Oarlo";

/**
 * Adding a tunnel (196:14570…196:16761): with a Cloudflare account (an API token from a link with the
 * permissions filled in, then a domain and subdomain, then the steps), or one you already have.
 */
function TunnelSheet() {
  const way = signal<"cloudflare" | "have">("cloudflare");
  const stage = signal<"choose" | "token" | "address" | "creating" | "nodomain" | "done">("choose");
  const apiToken = signal("");
  const zones = signal<Zone[]>([]);
  const zone = signal<string>("");
  const sub = signal("oarlo");
  const steps = signal<Record<string, "wait" | "run" | "done">>({ create: "wait", dns: "wait", start: "wait" });
  const names = signal<{ name: string; host: string }>({ name: "", host: "" });
  const error = signal<string | null>(null);
  const busy = signal(false);
  const runToken = signal("");
  const haveUrl = signal("");
  const z = () => zones().find((x) => x.id === zone());
  const cloudflaredMissing = () => (state()?.status?.problems ?? []).some((p) => p.code === "cloudflared_missing");

  const signIn = () => {
    void openUrl(TOKEN_LINK);
    stage.set("token");
  };
  const listZones = async () => {
    busy.set(true);
    error.set(null);
    try {
      const r = await request("tunnel_zones", { api_token: apiToken().trim() });
      zones.set(r.zones);
      if (r.zones.length === 0) stage.set("nodomain");
      else {
        zone.set(r.zones[0].id);
        stage.set("address");
      }
    } catch (e) {
      error.set(String((e as Error)?.message ?? e));
    }
    busy.set(false);
  };
  const create = async () => {
    stage.set("creating");
    error.set(null);
    const base = { api_token: apiToken().trim(), zone: z()!.id, zone_name: z()!.name, account: z()!.account, subdomain: sub() };
    for (const step of ["create", "dns", "start"] as const) {
      steps.update((s) => ({ ...s, [step]: "run" }));
      try {
        const r = await request("tunnel_setup", { ...base, step });
        if (step === "create") names.set({ name: r.result.name, host: r.result.hostname });
        if (step === "start") await request("tunnel_check", { wait: 30 });
      } catch (e) {
        const m = String((e as Error)?.message ?? e);
        error.set(m === "cloudflared_missing" ? t("tunnel.needs_cloudflared") : m);
        return;
      }
      steps.update((s) => ({ ...s, [step]: "done" }));
    }
    apiToken.set("");
    stage.set("done");
  };
  const addExisting = async () => {
    busy.set(true);
    const e = await act("tunnel_add", { url: haveUrl(), token: runToken().trim() || undefined });
    busy.set(false);
    if (e) return error.set(e.includes("encrypted") ? t("public.insecure") : e);
    panel.set(null);
  };
  const Err = () => (
    <If when={error()}>
      <Text class="-mt-1.5 text-[11px] text-destructive">{error()}</Text>
    </If>
  );
  const StepLine = (p: { s: "create" | "dns" | "start"; label: string }) => (
    <View class="flex-row items-center gap-2">
      <View class="h-3.5 w-3.5 items-center justify-center">
        <If when={steps()[p.s] === "done"} else={<If when={steps()[p.s] === "run"}><Spinner /></If>}>
          <CheckMark />
        </If>
      </View>
      <Text class={`text-[13px] leading-[18px] ${steps()[p.s] === "wait" ? "text-text-tertiary" : "text-foreground"}`}>{p.label}</Text>
    </View>
  );
  return (
    <View testID="tunnel-panel">
      <If when={stage() === "choose"}>
        <Sheet
          title={t("tunnel.title")}
          intro={t("tunnel.intro")}
          footer={
            <>
              <If when={way() === "have"}>
                <Button
                  label={t("common.test")}
                  disabled={!haveUrl().trim()}
                  onPress={() => void request("route_test", { url: haveUrl().replace(/^https:/, "wss:") }).then((r) => error.set(r.ok ? null : t("test.fail")))}
                />
              </If>
              <Spacer />
              <Cancel />
              <If when={way() === "have"} else={<Button label={t("tunnel.browser")} kind="prominent" onPress={signIn} testID="tunnel-signin" />}>
                <Button label={t("common.add")} kind="prominent" loading={busy()} disabled={!haveUrl().trim()} onPress={() => void addExisting()} testID="tunnel-add" />
              </If>
            </>
          }
        >
          <ChoiceCard
            testID="tunnel-cloudflare"
            on={way() === "cloudflare"}
            onPress={() => way.set("cloudflare")}
            icon={() => <Brand name="cloudflare" size={28} />}
            title={t("tunnel.cloudflare")}
            detail={t("tunnel.cloudflare_detail")}
          />
          <ChoiceCard testID="tunnel-have" on={way() === "have"} onPress={() => way.set("have")} icon={(h) => <Kubai name="link" size={28} hover={h} />} title={t("tunnel.have")} detail={t("tunnel.have_detail")} />
          <If when={way() === "have"}>
            <Group>
              <FormRow label={t("tunnel.token_optional")} right={<Field testID="tunnel-token" value={runToken()} onChange={runToken.set} placeholder="eyJhIjoi…" />} />
              <FormRow label={t("add.address")} right={<Field testID="tunnel-url" value={haveUrl()} onChange={haveUrl.set} placeholder="https://oarlo.example.com" />} last />
            </Group>
            <Text class="-mt-1.5 text-[11px] text-text-secondary">{t("tunnel.token_explain")}</Text>
          </If>
          <Err />
        </Sheet>
      </If>

      <If when={stage() === "token"}>
        <Sheet
          title={t("tunnel.token_step")}
          intro={t("tunnel.token_help")}
          footer={
            <>
              <Link label={t("tunnel.open_again")} onPress={() => void openUrl(TOKEN_LINK)} />
              <Spacer />
              <Cancel />
              <Button label={t("common.continue")} kind="prominent" loading={busy()} disabled={!apiToken().trim()} onPress={() => void listZones()} testID="api-token-continue" />
            </>
          }
        >
          <Group>
            <FormRow label={t("tunnel.token_field")} right={<Field testID="api-token" value={apiToken()} onChange={apiToken.set} masked />} last />
          </Group>
          <Err />
        </Sheet>
      </If>

      <If when={stage() === "address"}>
        <Sheet
          title={t("tunnel.address_title")}
          footer={
            <>
              <Spacer />
              <Cancel />
              <Button label={t("tunnel.create")} kind="prominent" disabled={!sub()} onPress={() => void create()} testID="tunnel-create" />
            </>
          }
        >
          <View class="-mt-1.5 flex-row items-center gap-1.5">
            <Brand name="cloudflare" size={18} />
            <Text class="text-[11px] text-text-secondary">{t("tunnel.signed_in")}</Text>
          </View>
          <Group>
            <FormRow label={t("tunnel.domain")} right={<Popup label={t("tunnel.domain")} value={zone()} items={zones().map((x) => ({ value: x.id, title: x.name }))} onChange={zone.set} width={160} />} />
            <FormRow label={t("tunnel.subdomain")} right={<Field testID="subdomain" value={sub()} onChange={(v) => sub.set(v.toLowerCase().replace(/[^a-z0-9.-]/g, ""))} width={160} />} last />
          </Group>
          <Text class="-mt-1.5 text-[11px] text-text-secondary">
            {t("tunnel.address_label")} <Text style={MONO}>{`https://${sub()}.${z()?.name ?? ""}`}</Text>
          </Text>
          <If when={cloudflaredMissing()}>
            <Text class="-mt-1.5 text-[11px] text-destructive">{t("tunnel.needs_cloudflared")}</Text>
          </If>
        </Sheet>
      </If>

      <If when={stage() === "creating" || stage() === "done"}>
        <Sheet
          title={stage() === "done" ? t("tunnel.added") : t("tunnel.creating")}
          footer={
            <>
              <Spacer />
              <If when={stage() === "done" || error()} else={<Button label={t("tunnel.background")} onPress={() => panel.set(null)} />}>
                <Button label={t("common.done")} kind="prominent" onPress={() => panel.set(null)} testID="tunnel-done" />
              </If>
            </>
          }
        >
          <View class="gap-2">
            <StepLine s="create" label={t("tunnel.step_create", { name: names().name || "…" })} />
            <StepLine s="dns" label={t("tunnel.step_dns", { host: names().host || `${sub()}.${z()?.name ?? ""}` })} />
            <StepLine s="start" label={t("tunnel.step_start")} />
          </View>
          <Text class="text-[11px] text-text-secondary">{t("tunnel.after")}</Text>
          <Err />
        </Sheet>
      </If>

      <If when={stage() === "nodomain"}>
        <Sheet
          title={t("tunnel.title")}
          intro={t("tunnel.no_domain")}
          footer={
            <>
              <Button label={t("tunnel.add_domain")} onPress={() => void openUrl("https://dash.cloudflare.com/?to=/:account/add-site")} />
              <Spacer />
              <Cancel />
              <Button label={t("tunnel.use_tailscale")} kind="prominent" onPress={() => panel.set("tailscale")} />
            </>
          }
        >
          <View />
        </Sheet>
      </If>
    </View>
  );
}

/** One route (191:15869): address, type and source, state; test it, turn it off, remove it. */
function RouteDetail() {
  const r = () => (state()?.routes ?? []).find((x) => x.url === detailUrl());
  const tested = signal<boolean | null>(null);
  const busy = signal(false);
  const test = async () => {
    busy.set(true);
    try {
      tested.set((await request(r()!.type === "tunnel" ? "tunnel_check" : "route_test", { url: r()!.url, wait: 10 })).ok);
    } catch {
      tested.set(false);
    }
    busy.set(false);
  };
  return (
    <If when={r()}>
      {(route) => (
        <Sheet
          testID="route-detail"
          title={routeTitle(route())}
          footer={
            <>
              <Button label={t("common.test")} loading={busy()} onPress={() => void test()} testID="detail-test" />
              <Button label={route().off ? t("ts.enable") : t("ts.disable")} onPress={() => void act("route_set", { url: route().url, off: !route().off })} testID="detail-toggle" />
              <If when={route().manual || route().type === "tunnel"}>
                <Button label={t("routes.remove")} kind="destructive" onPress={() => void removeRoute(route()).then(() => panel.set(null))} />
              </If>
              <Spacer />
              <Button label={t("common.done")} kind="prominent" onPress={() => panel.set(null)} />
            </>
          }
        >
          <Group>
            <FormRow label={t("ts.address")} right={<Text class="text-[12px] leading-4 text-text-secondary" style={MONO}>{routeAddress(route().url)}</Text>} />
            <FormRow label={t("add.type")} right={<Text class="text-[13px] leading-[18px] text-text-secondary">{note(route()) ?? routeTypeText(route().type)}</Text>} />
            <If when={route().label === "Tailscale"}>
              <FormRow label={t("ts.method")} right={<Text class="text-[13px] leading-[18px] text-text-secondary">{route().source ?? t("routes.via_this_mac")}</Text>} />
            </If>
            <FormRow
              label={t("ts.status")}
              right={
                <View class="flex-row items-center gap-[5px]">
                  <Dot tone={STATE_TONE[route().state]} size={7} />
                  <Text class={`text-[13px] leading-[18px] ${route().state === "unreachable" ? "text-destructive" : "text-text-secondary"}`}>{t(`rstate.${route().state}`)}</Text>
                </View>
              }
              last
            />
          </Group>
          <If when={tested() !== null}>
            <Text class={`-mt-1.5 text-[11px] ${tested() ? "text-success" : "text-destructive"}`}>{tested() ? t("test.ok") : t("test.fail")}</Text>
          </If>
        </Sheet>
      )}
    </If>
  );
}

