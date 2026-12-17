// Routes, in three kinds by what a phone needs to reach this Mac: the local network (the same
// network; found by itself), private networks (the phone on the same network tool: Tailscale,
// ZeroTier, WireGuard, Surge Ponte, …; found by itself when the system has its interface, else
// added by hand) and public addresses (nothing on the phone: a Cloudflare tunnel Oarlo makes, or
// an address the user has). Devices try them in that order, and within a kind in the user's order.
import { openUrl, signal, Text, View } from "nsh";
import { AlertDialog, Input } from "nsh/base";
import { Menu } from "nsh/desktop";
import { t } from "nsh/i18n";
import { act, request, state, type Route } from "./state";
import {
  Brand, Button, CheckMark, ChoiceCard, Chevron, Dot, FormRow, Group, GroupHeader, Kubai, Link, ListRow, MONO, PageHeader, Popup,
  ProblemRow, RouteIcon, routeAddress, routeTitle, routeTypeText, Sheet, SheetWindow, Spinner, Toggle, type Tone,
} from "./ui";

type Panel = null | "private" | "public" | "detail" | "edit";
export const panel = signal<Panel>(null);
/** The route the detail sheet shows. */
const detailUrl = signal<string | null>(null);
/** The network "Add a private network" starts on. */
const privateNet = signal<Network>("Tailscale");

type Kind = "lan" | "private" | "public";
const KINDS: Kind[] = ["lan", "private", "public"];
export const kindOf = (r: Pick<Route, "type">): Kind => (r.type === "lan" ? "lan" : r.type === "private" ? "private" : "public");

const STATE_TONE: Record<Route["state"], Tone> = { in_use: "live", available: "success", unreachable: "destructive", off: "hollow" };

/** Which app put this Mac on a private network, beside its name ("通过 Surge"). */
const note = (r: Route) => (r.type === "private" && r.source ? t("routes.via", { app: r.source }) : undefined);

/** Why a route can't be reached, in words (Route Row, Unreachable: the reason under it). */
function reason(r: Route): string {
  if (r.reason === "cloudflared_missing") return t("problem.cloudflared_missing");
  if (r.type === "tunnel") return t("problem.tunnel_down");
  if (r.type === "lan") return t("routes.reason_lan");
  if (r.type === "private") return t("routes.reason_private");
  return t("routes.reason_public");
}

/** Moves a route past its neighbor of the same kind (devices try the kinds in a fixed order). */
async function move(url: string, by: number) {
  const all = state()?.routes ?? [];
  const r = all.find((x) => x.url === url);
  if (!r) return;
  const same = all.filter((x) => kindOf(x) === kindOf(r)).map((x) => x.url);
  const i = same.indexOf(url);
  const j = i + by;
  if (j < 0 || j >= same.length) return;
  [same[i], same[j]] = [same[j], same[i]];
  await act("route_order", { urls: KINDS.flatMap((k) => (k === kindOf(r) ? same : all.filter((x) => kindOf(x) === k).map((x) => x.url))) });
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

const openDetail = (r: Route) => {
  detailUrl.set(r.url);
  panel.set("detail");
};
/** Edits a route added by hand: the sheet it was added with, filled in. */
const openEdit = (r: Route) => {
  detailUrl.set(r.url);
  panel.set("edit");
};

/** Route Row (148:390): icon, name and note, address (mono 12/16), status dot and word, then a switch or a chevron. */
function RouteRow(props: { r: Route; compact?: boolean; last: boolean; onOpen?: () => void }) {
  const r = () => props.r;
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
      <If when={!props.compact} else={<If when={props.onOpen}><Chevron /></If>}>
        <Toggle on={!r().off} label={routeTitle(r())} testID={`toggle-${r().url}`} onChange={(on) => void act("route_set", { url: r().url, off: !on })} />
      </If>
    </ListRow>
  );
}

/** The routes in trying order, kinds together, without switches or reasons (overview, first run); a row that says how to be reached from anywhere when none can. */
export function RouteRows(props: { onOpen?: (r: Route) => void }) {
  const routes = () => state()?.routes ?? [];
  const local = () => routes().every((r) => kindOf(r) === "lan");
  return (
    <>
      <Each of={routes()} key={(r) => r.url}>
        {(r, i) => <RouteRow r={r()} compact last={i() === routes().length - 1 && !local()} onOpen={props.onOpen ? () => props.onOpen!(r()) : undefined} />}
      </Each>
      <If when={local()}>
        <ListRow testID="routes-away" label={t("routes.away")} last icon={() => <Kubai name="globe" size={28} />}>
          <Text class="line-clamp-1 flex-1 text-[13px] leading-[18px] text-text-secondary">{t("routes.away")}</Text>
        </ListRow>
      </If>
    </>
  );
}

/** One kind's routes on the Routes page, when it has any: a switch on each, right-click for details, moving, removing. */
function KindGroup(props: { kind: Kind }) {
  const routes = () => (state()?.routes ?? []).filter((r) => kindOf(r) === props.kind);
  return (
    <If when={routes().length > 0}>
      <GroupHeader title={t(`kind.${props.kind}`)} />
      <Group testID={`routes-${props.kind}`}>
        <Each of={routes()} key={(r) => r.url}>
          {(r, i) => (
            <View
              onContextMenu={(e) =>
                void Menu.popup(
                  [
                    { label: t("routes.details"), onSelect: () => openDetail(r()) },
                    r().manual && { label: t("routes.edit"), onSelect: () => openEdit(r()) },
                    { type: "separator" as const },
                    { label: t("routes.move_up"), disabled: i() === 0, onSelect: () => void move(r().url, -1) },
                    { label: t("routes.move_down"), disabled: i() === routes().length - 1, onSelect: () => void move(r().url, 1) },
                    (r().manual || r().type === "tunnel") && { type: "separator" as const },
                    (r().manual || r().type === "tunnel") && { label: t("routes.remove"), onSelect: () => void removeRoute(r()) },
                  ],
                  e.pagePosition,
                )
              }
            >
              <RouteRow r={r()} last={i() === routes().length - 1} onOpen={() => openDetail(r())} />
            </View>
          )}
        </Each>
      </Group>
      <Text class="px-1 pt-1 text-[11px] leading-[14px] text-text-secondary">{t(`kind.${props.kind}_help`)}</Text>
    </If>
  );
}

/** Below the local network while no route reaches this Mac from elsewhere: the two ways to add one. */
function AwayCallout() {
  return (
    <View testID="routes-away" class="mt-3 gap-2.5 rounded-xl bg-fill-hover p-3.5">
      <View class="gap-0.5">
        <Text class="text-[13px] leading-[18px] font-semibold text-foreground">{t("routes.away_title")}</Text>
        <Text class="text-[12px] leading-4 text-text-secondary">{t("routes.away_body")}</Text>
      </View>
      <View class="flex-row gap-2">
        <Button label={t("routes.add_private")} onPress={() => panel.set("private")} testID="add-private" />
        <Button label={t("routes.add_public")} onPress={() => panel.set("public")} testID="add-public" />
      </View>
    </View>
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
            onPress={(at) => void Menu.popup((["private", "public"] as const).map((k) => ({ label: t(`routes.add_${k}`), onSelect: () => panel.set(k) })), at)}
            testID="add-route"
          />
        }
      />
      <View testID="route-list" class="flex-1 gap-1.5 px-6 pb-6 pt-0.5">
        <Each of={KINDS}>{(k) => <KindGroup kind={k()} />}</Each>
        <If when={(state()?.routes ?? []).every((r) => kindOf(r) === "lan")}>
          <AwayCallout />
        </If>
        <Text class="px-1 pt-3 text-[11px] leading-[14px] text-text-tertiary">{t("routes.help")}</Text>
      </View>
      <SheetWindow id="route-sheet" open={!!panel()} onClose={() => panel.set(null)} width={420}>
        {() => (
          <>
            <If when={panel() === "private"}>
              <PrivateSheet />
            </If>
            <If when={panel() === "public"}>
              <PublicSheet />
            </If>
            <If when={panel() === "detail"}>
              <RouteDetail />
            </If>
            <If when={panel() === "edit"}>
              {(() => {
                const r = (state()?.routes ?? []).find((x) => x.url === detailUrl());
                return r ? r.type === "private" ? <PrivateSheet edit={r} /> : <PublicAddressSheet edit={r} /> : null;
              })()}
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

type Network = "Tailscale" | "ZeroTier" | "WireGuard" | "Surge Ponte" | "other";
const NETWORKS: Network[] = ["Tailscale", "ZeroTier", "WireGuard", "Surge Ponte", "other"];
const HELP = { Tailscale: "private.help_tailscale", ZeroTier: "private.help_zerotier", WireGuard: "private.help_wireguard", "Surge Ponte": "private.help_surge_ponte", other: "private.help_other" } as const;
const PLACEHOLDER: Record<Network, string> = { Tailscale: "my-mac / 100.64.0.1", ZeroTier: "10.147.17.3", WireGuard: "10.0.0.2", "Surge Ponte": "MyMac", other: "10.0.0.5" };

/**
 * Adding a private network: which network, and this Mac's name or address on it. One that the system
 * joins (its client makes an interface) shows up by itself; this is for one that doesn't, such as an
 * app that runs the network inside itself, or Surge Ponte (`<name>.sgponte`).
 */
function PrivateSheet(props: { edit?: Route }) {
  const was = props.edit;
  const wasNet = (): Network => (was && (NETWORKS as string[]).includes(was.label ?? "") ? (was.label as Network) : was ? "other" : privateNet());
  const net = signal<Network>(wasNet());
  const address = signal(was ? (wasNet() === "Surge Ponte" ? routeAddress(was.url).replace(/\.sgponte(:\d+)?$/, "") : routeAddress(was.url)) : "");
  const error = signal<string | null>(null);
  const tested = signal<boolean | null>(null);
  const busy = signal(false);
  const port = () => state()?.status?.port ?? 7600;
  const ponte = () => net() === "Surge Ponte";
  const url = () => {
    let a = address().trim().replace(/\/+$/, "").replace(/^(wss?|https?):\/\//i, "");
    if (ponte()) a = `${a.replace(/\.sgponte$/i, "").toLowerCase()}.sgponte`;
    if (!/:\d+$/.test(a)) a += `:${port()}`;
    return `ws://${a}`;
  };
  const valid = () => (ponte() ? /^[a-z0-9_-]+(\.sgponte)?$/i.test(address().trim()) : /^[\w.-]+(:\d+)?$/.test(address().trim().replace(/^(wss?|https?):\/\//i, "")));
  const reset = () => {
    tested.set(null);
    error.set(null);
  };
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
    const network = net() === "other" ? undefined : net();
    const e = was
      ? await act("route_edit", { url: was.url, new_url: url(), kind: "private", network })
      : await act("route_add", { url: url(), kind: "private", network });
    if (e) return error.set(e);
    panel.set(null);
  };
  return (
    <Sheet
      testID="private-panel"
      title={was ? t("routes.edit_title") : t("private.title")}
      intro={was ? undefined : t("private.intro")}
      footer={
        <>
          <Button label={t("common.test")} loading={busy()} disabled={!valid()} onPress={() => void test()} testID="route-test" />
          <Spacer />
          <Cancel />
          <Button label={was ? t("common.save") : t("common.add")} kind="prominent" disabled={!valid()} onPress={() => void add()} testID="route-add" />
        </>
      }
    >
      <Group>
        <FormRow
          label={t("private.network")}
          right={
            <Popup
              label={t("private.network")}
              testID="private-network"
              value={net()}
              width={150}
              items={NETWORKS.map((n) => ({ value: n, title: n === "other" ? t("private.other") : n }))}
              onChange={(v) => {
                net.set(v as Network);
                reset();
              }}
            />
          }
        />
        <FormRow
          label={ponte() ? t("private.ponte_name") : t("private.address")}
          right={
            <Field
              testID="route-address"
              value={address()}
              onChange={(v) => {
                address.set(v);
                reset();
              }}
              placeholder={PLACEHOLDER[net()]}
              width={190}
            />
          }
          last
        />
      </Group>
      <Text class="-mt-1.5 text-[11px] leading-[14px] text-text-secondary">{t(HELP[net()])}</Text>
      <If when={valid()}>
        <Text class="-mt-2 text-[11px] leading-[14px] text-text-secondary">
          {t("tunnel.address_label")} <Text style={MONO}>{routeAddress(url())}</Text>
        </Text>
      </If>
      <If when={tested() !== null}>
        <Text class={`-mt-2 text-[11px] ${tested() ? "text-success" : "text-text-secondary"}`}>{tested() ? t("test.ok") : t("private.test_fail")}</Text>
      </If>
      <If when={error()}>
        <Text class="-mt-2 text-[11px] text-destructive">{error()}</Text>
      </If>
    </Sheet>
  );
}

/** Editing a public address added by hand (a tunnel the user runs, or their own server). */
function PublicAddressSheet(props: { edit: Route }) {
  const address = signal(props.edit.url.replace(/^wss:\/\//, "https://"));
  const error = signal<string | null>(null);
  const url = () => address().trim().replace(/\/+$/, "").replace(/^https:\/\//i, "wss://").replace(/^(?!wss?:\/\/)/, "wss://");
  const insecure = () => /^(ws|http):\/\//i.test(address().trim());
  const save = async () => {
    const e = await act("route_edit", { url: props.edit.url, new_url: url(), kind: "public" });
    if (e) return error.set(e.includes("wss") ? t("public.insecure") : e);
    panel.set(null);
  };
  return (
    <Sheet
      testID="public-edit"
      title={t("routes.edit_title")}
      footer={
        <>
          <Spacer />
          <Cancel />
          <Button label={t("common.save")} kind="prominent" disabled={!address().trim() || insecure()} onPress={() => void save()} testID="route-save" />
        </>
      }
    >
      <Group>
        <FormRow label={t("add.address")} right={<Field testID="route-address" value={address()} onChange={(v) => { address.set(v); error.set(null); }} placeholder="https://oarlo.example.com" />} last />
      </Group>
      <If when={error() || insecure()}>
        <Text class="-mt-1.5 text-[11px] text-destructive">{error() ?? t("public.insecure")}</Text>
      </If>
    </Sheet>
  );
}

type Zone = { id: string; name: string; account: string };
const TOKEN_LINK =
  "https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22argotunnel%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22dns%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22zone%22%2C%22type%22%3A%22read%22%7D%5D&accountId=%2A&zoneId=all&name=Oarlo";

/**
 * Adding a public address: a Cloudflare tunnel Oarlo makes (an API token from a link with the
 * permissions filled in, then a domain and subdomain, then the steps; 196:14570…196:16761), or an
 * address the user has (a tunnel they run, with its token or not, or their own server).
 */
function PublicSheet() {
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
    const url = haveUrl().trim();
    // With a token Oarlo runs the tunnel; without one the address is the user's to keep up.
    const e = runToken().trim()
      ? await act("tunnel_add", { url, token: runToken().trim() })
      : await act("route_add", { url: url.replace(/^https:\/\//i, "wss://").replace(/^(?!wss?:\/\/)/, "wss://"), kind: "public" });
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
    <View testID="public-panel">
      <If when={stage() === "choose"}>
        <Sheet
          title={t("public.title")}
          intro={t("public.intro")}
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
              <Button
                label={t("tunnel.use_private")}
                kind="prominent"
                onPress={() => {
                  privateNet.set("Tailscale");
                  panel.set("private");
                }}
              />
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
              <If when={route().manual}>
                <Button label={t("routes.edit")} onPress={() => openEdit(route())} testID="detail-edit" />
              </If>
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
            <FormRow label={t("add.type")} right={<Text class="text-[13px] leading-[18px] text-text-secondary">{t(`kind.${kindOf(route())}`)}</Text>} />
            <If when={route().type === "private"}>
              <FormRow label={t("private.network")} right={<Text class="text-[13px] leading-[18px] text-text-secondary">{route().label ?? t("private.other")}</Text>} />
            </If>
            <If when={route().source}>
              <FormRow label={t("ts.method")} right={<Text class="text-[13px] leading-[18px] text-text-secondary">{t("routes.via", { app: route().source! })}</Text>} />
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

