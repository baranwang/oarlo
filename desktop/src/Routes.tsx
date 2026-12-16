// Routes: one flat list in trying order, Tailscale set-up, adding a private-network address,
// a public address or a tunnel. docs/design/desktop.md §5.3; Figma Desktop "连接 · 主机端".
import { cleanup, effect, openUrl, Scroll, signal, Text, View } from "nsh";
import { AlertDialog, ContextMenu, Dialog, Input, Select } from "nsh/base";
import { t } from "nsh/i18n";
import { act, request, state, tailscaleRoute, type Route } from "./state";
import { Brand, Button, Dot, Group, Icon, Kubai, Link, PageHeader, Row, RouteIcon, routeAddress, routeTitle, routeTypeText, Spinner, Toggle } from "./ui";
import check from "../assets/icons/check-line.svg";
import up from "../assets/icons/arrow-up-s-line.svg";
import down from "../assets/icons/arrow-down-s-line.svg";

type Panel = null | "tailscale" | "private" | "public" | "tunnel" | "detail";
export const panel = signal<Panel>(null);
const addOpen = signal(false);
/** The route the detail panel shows. */
const detailUrl = signal<string | null>(null);

const STATE_TONE = { in_use: "live", available: "success", unreachable: "destructive", off: "idle" } as const;

/** "Private network · via Surge" under a Tailscale route; the type for others that have a provider. */
function note(r: Route): string | undefined {
  if (r.label === "Tailscale")
    return `${routeTypeText("private")} · ${r.source ? t("routes.via", { app: r.source }) : t("routes.via_this_mac")}`;
  if (r.label && r.label !== "This computer" && r.type !== "tunnel") return routeTypeText(r.type);
  return undefined;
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

/**
 * The route rows: each with its icon, name, address, state and switch; the Tailscale row
 * that isn't set up yet offers "Set up…" (not a problem). `compact` (overview, first run)
 * leaves out the switches and the ordering.
 */
export function RouteRows(props: { compact?: boolean; onOpen?: (r: Route) => void }) {
  const routes = () => state()?.routes ?? [];
  const noTailscale = () => !tailscaleRoute();
  const count = () => routes().length + (noTailscale() ? 1 : 0);
  return (
    <>
      <Each of={routes()} key={(r) => r.url}>
        {(r, i) => {
          const row = (
            <Row
              testID={`route-${r().url}`}
              title={routeTitle(r())}
              note={note(r())}
              icon={<RouteIcon route={r()} />}
              dim={r().off}
              onPress={props.onOpen ? () => props.onOpen!(r()) : undefined}
              right={
                <View class="flex-row items-center gap-3">
                  <Text class="font-mono text-[11px] text-text-secondary">{routeAddress(r().url)}</Text>
                  <View class="flex-row items-center gap-1">
                    <Dot tone={STATE_TONE[r().state]} />
                    <Text class={`text-[12px] ${r().state === "unreachable" ? "text-destructive" : "text-text-secondary"}`}>{t(`rstate.${r().state}`)}</Text>
                  </View>
                  <If when={!props.compact}>
                    <Toggle on={!r().off} label={routeTitle(r())} testID={`toggle-${r().url}`} onChange={(on) => void act("route_set", { url: r().url, off: !on })} />
                  </If>
                </View>
              }
              chevron={!!props.onOpen}
              last={i() === count() - 1}
            />
          );
          return (
            <If when={!props.compact} else={row}>
              <ContextMenu
                items={[
                  { id: "up", label: t("routes.move_up"), disabled: i() === 0 },
                  { id: "down", label: t("routes.move_down"), disabled: i() === routes().length - 1 },
                  ...(r().manual || r().type === "tunnel" ? [{ id: "remove", label: t("routes.remove"), destructive: true }] : []),
                ]}
                onSelect={({ id }) => void (id === "up" ? move(r().url, -1) : id === "down" ? move(r().url, 1) : removeRoute(r()))}
                trigger={
                <View class="flex-row items-center">
                  <View class="flex-1">{row}</View>
                  <View class="gap-0 pr-2">
                    <View role="button" accessibilityLabel={t("routes.move_up")} onPress={() => void move(r().url, -1)} class="active:opacity-60">
                      <Icon src={up} class="h-3.5 w-3.5 tint-text-tertiary" />
                    </View>
                    <View role="button" accessibilityLabel={t("routes.move_down")} onPress={() => void move(r().url, 1)} class="active:opacity-60">
                      <Icon src={down} class="h-3.5 w-3.5 tint-text-tertiary" />
                    </View>
                  </View>
                </View>
                }
              />
            </If>
          );
        }}
      </Each>
      <If when={noTailscale()}>
        <Row
          testID="tailscale-not-set-up"
          title="Tailscale"
          note={t("ts.not_set_up")}
          icon={<Brand name="tailscale" size={22} />}
          right={<Button label={t("ts.set_up")} onPress={() => panel.set("tailscale")} testID="tailscale-set-up" />}
          last
        />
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
          <Button label={t("routes.add")} onPress={() => addOpen.set(!addOpen())} testID="add-route" />
        }
      />
      <Scroll class="flex-1" contentClass="gap-2 px-5 pb-6">
        <Group testID="route-list">
          <RouteRows
            onOpen={(r) => {
              detailUrl.set(r.url);
              panel.set("detail");
            }}
          />
        </Group>
        <Text class="px-1 text-[11px] text-text-secondary">{t("routes.help")}</Text>
      </Scroll>
      <If when={addOpen()}>
              <View testID="add-route-menu" class="absolute right-5 top-[38px] w-52 gap-0.5 rounded-[8px] border border-hairline bg-popup p-1 shadow-lg">
                <Each of={["private", "tunnel", "public"] as const}>
                  {(k) => (
                    <Text
                      role="menuitem"
                      onPress={() => {
                        addOpen.set(false);
                        panel.set(k());
                      }}
                      class="h-6 rounded-[4px] px-2 text-[13px] leading-6 text-foreground hover:bg-control hover:text-white"
                    >
                      {t(`routes.add_${k()}`)}
                    </Text>
                  )}
                </Each>
              </View>
            </If>
      <Dialog open={!!panel()} onOpenChange={({ open }) => !open && panel.set(null)} class="w-[400px] rounded-[12px] bg-popup p-5 shadow-lg">
        <If when={panel() === "tailscale"}>
          <TailscalePanel />
        </If>
        <If when={panel() === "private" || panel() === "public"}>
          <AddressPanel kind={panel() as "private" | "public"} />
        </If>
        <If when={panel() === "tunnel"}>
          <TunnelPanel />
        </If>
        <If when={panel() === "detail"}>
          <RouteDetail />
        </If>
      </Dialog>
    </>
  );
}

/** A radio card: a choice with an icon, a title and what it means. */
function Choice(props: { on: boolean; onPress: () => void; icon: any; title: string; detail: string; children?: any; testID?: string }) {
  return (
    <View
      role="radio"
      testID={props.testID}
      accessibilityState={{ checked: props.on }}
      accessibilityLabel={props.title}
      onPress={props.onPress}
      class={`flex-row gap-3 rounded-[10px] border p-3 ${props.on ? "border-control" : "border-hairline"}`}
    >
      <View class={`mt-0.5 h-4 w-4 items-center justify-center rounded-full border ${props.on ? "border-control bg-control" : "border-hairline"}`}>
        <If when={props.on}>
          <View class="h-1.5 w-1.5 rounded-full bg-white" />
        </If>
      </View>
      {props.icon}
      <View class="flex-1 gap-0.5">
        <Text class="text-[13px] font-medium text-foreground">{props.title}</Text>
        <Text class="text-[11px] text-text-secondary">{props.detail}</Text>
        {props.children}
      </View>
    </View>
  );
}

function PanelTitle(props: { title: string; intro?: string }) {
  return (
    <View class="gap-1 pb-3">
      <Text class="text-[13px] font-semibold text-foreground">{props.title}</Text>
      <If when={props.intro}>
        <Text class="text-[11px] text-text-secondary">{props.intro}</Text>
      </If>
    </View>
  );
}

/** "Set up Tailscale": already uses Tailscale or Surge (keeps checking, closes once found), or sign in inside Oarlo. */
function TailscalePanel() {
  const choice = signal<"already" | "signin">("already");
  const found = () => tailscaleRoute();
  effect(() => {
    if (!found() || choice() !== "already") return;
    const timer = setTimeout(() => panel.set(null), 1200);
    cleanup(() => clearTimeout(timer));
  });
  const signIn = () =>
    // Not built yet: an embedded Tailscale node for Oarlo (see the PR's open items).
    void AlertDialog.show({ title: t("ts.signin"), description: t("ts.signin_unavailable"), actions: [{ id: "ok", label: t("common.ok"), role: "cancel" }] });
  return (
    <View testID="tailscale-panel" class="gap-2">
      <PanelTitle title={t("ts.title")} intro={t("ts.intro")} />
      <Choice on={choice() === "already"} onPress={() => choice.set("already")} icon={<Kubai name="laptop" size={22} />} title={t("ts.already")} detail={t("ts.already_detail")} testID="ts-already">
        <If when={choice() === "already"}>
          <View class="flex-row items-center gap-1.5 pt-1">
            <If when={found()} else={<Spinner class="h-3 w-3 tint-text-tertiary" />}>
              <Icon src={check} class="h-3 w-3 tint-success" />
            </If>
            <Text class="text-[11px] text-text-tertiary">{found() ? t("ts.found", { address: routeAddress(found()!.url) }) : t("ts.checking")}</Text>
          </View>
        </If>
      </Choice>
      <Choice on={choice() === "signin"} onPress={() => choice.set("signin")} icon={<Brand name="tailscale" size={22} />} title={t("ts.signin")} detail={t("ts.signin_detail")} testID="ts-signin" />
      <View class="flex-row items-center gap-2 pt-3">
        <Button label={t("ts.manual")} onPress={() => panel.set("private")} />
        <View class="flex-1" />
        <Button label={t("common.cancel")} onPress={() => panel.set(null)} />
        <If when={choice() === "signin"} else={<Button label={t("common.done")} primary disabled={!found()} onPress={() => panel.set(null)} />}>
          <Button label={t("ts.signin_button")} primary onPress={signIn} testID="ts-signin-button" />
        </If>
      </View>
    </View>
  );
}

/** A private-network address (ws:// is fine there) or a public address (wss:// only). */
function AddressPanel(props: { kind: "private" | "public" }) {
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
    <View testID={`${props.kind}-panel`} class="gap-2">
      <PanelTitle title={props.kind === "public" ? t("public.title") : t("private.title")} intro={props.kind === "public" ? t("public.help", { port: port() }) : t("private.help")} />
      <Group>
        <Row title={t("add.type")} right={<Text class="text-[13px] text-text-secondary">{routeTypeText(props.kind)}</Text>} />
        <Row
          title={t("add.address")}
          right={
            <Input
              testID="route-address"
              value={address()}
              onChange={({ value }) => {
                address.set(value);
                tested.set(null);
                error.set(null);
              }}
              placeholder={props.kind === "public" ? "https://oarlo.example.com" : "10.147.17.3"}
              autoCapitalize="none"
              autoCorrect={false}
              class="w-56 rounded-[6px] border border-hairline bg-surface px-2 py-0.5 font-mono text-[12px] text-foreground"
            />
          }
          last
        />
      </Group>
      <If when={error() || insecure()}>
        <Text class="text-[11px] text-destructive">{error() ?? t("public.insecure")}</Text>
      </If>
      <If when={tested() !== null}>
        <Text class={`text-[11px] ${tested() ? "text-success" : "text-destructive"}`}>{tested() ? t("test.ok") : t("test.fail")}</Text>
      </If>
      <View class="flex-row items-center gap-2 pt-2">
        <Button label={t("common.test")} loading={busy()} disabled={!address().trim() || insecure()} onPress={() => void test()} testID="route-test" />
        <View class="flex-1" />
        <Button label={t("common.cancel")} onPress={() => panel.set(null)} />
        <Button label={t("common.add")} primary disabled={!address().trim() || insecure()} onPress={() => void add()} testID="route-add" />
      </View>
    </View>
  );
}

type Zone = { id: string; name: string; account: string };

/**
 * Adding a tunnel: with a Cloudflare account (an API token from a link with the permissions
 * filled in, then a domain and subdomain, then the steps), or one you already have.
 */
function TunnelPanel() {
  const way = signal<"cloudflare" | "have">("cloudflare");
  const stage = signal<"choose" | "token" | "address" | "creating" | "nodomain" | "done">("choose");
  const apiToken = signal("");
  const zones = signal<Zone[]>([]);
  const zone = signal<string | null>(null);
  const sub = signal("oarlo");
  const steps = signal<Record<string, "wait" | "run" | "done">>({ create: "wait", dns: "wait", start: "wait" });
  const names = signal<{ name: string; host: string }>({ name: "", host: "" });
  const error = signal<string | null>(null);
  const busy = signal(false);
  const runToken = signal("");
  const haveUrl = signal("");
  const LINK =
    "https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22argotunnel%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22dns%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22zone%22%2C%22type%22%3A%22read%22%7D%5D&accountId=%2A&zoneId=all&name=Oarlo";
  const z = () => zones().find((x) => x.id === zone());
  const cloudflaredMissing = () => (state()?.status?.problems ?? []).some((p) => p.code === "cloudflared_missing");

  const signIn = () => {
    void openUrl(LINK);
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
  const StepLine = (p: { s: "create" | "dns" | "start"; label: string }) => (
    <View class="flex-row items-center gap-2">
      <If when={steps()[p.s] === "done"} else={<If when={steps()[p.s] === "run"} else={<View class="h-3.5 w-3.5" />}><Spinner class="h-3.5 w-3.5 tint-text-tertiary" /></If>}>
        <Icon src={check} class="h-3.5 w-3.5 tint-success" />
      </If>
      <Text class={`text-[13px] ${steps()[p.s] === "wait" ? "text-text-tertiary" : "text-foreground"}`}>{p.label}</Text>
    </View>
  );
  return (
    <View testID="tunnel-panel" class="gap-2">
      <If when={stage() === "choose"}>
        <PanelTitle title={t("tunnel.title")} intro={t("tunnel.intro")} />
        <Choice on={way() === "cloudflare"} onPress={() => way.set("cloudflare")} icon={<Brand name="cloudflare" size={22} />} title={t("tunnel.cloudflare")} detail={t("tunnel.cloudflare_detail")} testID="tunnel-cloudflare" />
        <Choice on={way() === "have"} onPress={() => way.set("have")} icon={<Kubai name="link" size={22} />} title={t("tunnel.have")} detail={t("tunnel.have_detail")} testID="tunnel-have" />
        <If when={way() === "have"}>
          <Group>
            <Row
              title={t("tunnel.token_optional")}
              right={<Input testID="tunnel-token" value={runToken()} onChange={({ value }) => runToken.set(value)} placeholder="eyJhIjoi…" class="w-48 rounded-[6px] border border-hairline bg-surface px-2 py-0.5 font-mono text-[12px] text-foreground" />}
            />
            <Row
              title={t("add.address")}
              right={<Input testID="tunnel-url" value={haveUrl()} onChange={({ value }) => haveUrl.set(value)} placeholder="https://oarlo.example.com" autoCapitalize="none" class="w-48 rounded-[6px] border border-hairline bg-surface px-2 py-0.5 font-mono text-[12px] text-foreground" />}
              last
            />
          </Group>
          <Text class="text-[11px] text-text-secondary">{t("tunnel.token_explain")}</Text>
        </If>
        <If when={error()}>
          <Text class="text-[11px] text-destructive">{error()}</Text>
        </If>
        <View class="flex-row items-center gap-2 pt-2">
          <If when={way() === "have"}>
            <Button label={t("common.test")} disabled={!haveUrl().trim()} onPress={() => void request("route_test", { url: haveUrl().replace(/^https:/, "wss:") }).then((r) => error.set(r.ok ? null : t("test.fail")))} />
          </If>
          <View class="flex-1" />
          <Button label={t("common.cancel")} onPress={() => panel.set(null)} />
          <If when={way() === "have"} else={<Button label={t("tunnel.browser")} primary onPress={signIn} testID="tunnel-signin" />}>
            <Button label={t("common.add")} primary loading={busy()} disabled={!haveUrl().trim()} onPress={() => void addExisting()} testID="tunnel-add" />
          </If>
        </View>
      </If>

      <If when={stage() === "token"}>
        <PanelTitle title={t("tunnel.token_step")} intro={t("tunnel.token_help")} />
        <Group>
          <Row
            title={t("tunnel.token_field")}
            right={<Input testID="api-token" value={apiToken()} onChange={({ value }) => apiToken.set(value)} masked class="w-56 rounded-[6px] border border-hairline bg-surface px-2 py-0.5 font-mono text-[12px] text-foreground" />}
            last
          />
        </Group>
        <If when={error()}>
          <Text class="text-[11px] text-destructive">{error()}</Text>
        </If>
        <View class="flex-row items-center gap-2 pt-2">
          <Link label={t("tunnel.open_again")} onPress={() => void openUrl(LINK)} />
          <View class="flex-1" />
          <Button label={t("common.cancel")} onPress={() => panel.set(null)} />
          <Button label={t("common.continue")} primary loading={busy()} disabled={!apiToken().trim()} onPress={() => void listZones()} testID="api-token-continue" />
        </View>
      </If>

      <If when={stage() === "address"}>
        <PanelTitle title={t("tunnel.address_title")} />
        <View class="flex-row items-center gap-1.5 pb-1">
          <Brand name="cloudflare" size={16} />
          <Text class="text-[11px] text-text-secondary">{t("tunnel.signed_in")}</Text>
        </View>
        <Group>
          <Row title={t("tunnel.domain")} right={<Select value={zone()} items={zones().map((x) => ({ value: x.id, title: x.name }))} onChange={({ value }) => zone.set(value)} accessibilityLabel={t("tunnel.domain")} />} />
          <Row
            title={t("tunnel.subdomain")}
            right={<Input testID="subdomain" value={sub()} onChange={({ value }) => sub.set(value.toLowerCase().replace(/[^a-z0-9.-]/g, ""))} class="w-48 rounded-[6px] border border-hairline bg-surface px-2 py-0.5 font-mono text-[12px] text-foreground" />}
            last
          />
        </Group>
        <Text class="font-mono text-[11px] text-text-secondary">{t("tunnel.address_preview", { url: `https://${sub()}.${z()?.name ?? ""}` })}</Text>
        <If when={cloudflaredMissing()}>
          <Text class="text-[11px] text-destructive">{t("tunnel.needs_cloudflared")}</Text>
        </If>
        <View class="flex-row items-center gap-2 pt-2">
          <View class="flex-1" />
          <Button label={t("common.cancel")} onPress={() => panel.set(null)} />
          <Button label={t("tunnel.create")} primary disabled={!sub()} onPress={() => void create()} testID="tunnel-create" />
        </View>
      </If>

      <If when={stage() === "creating" || stage() === "done"}>
        <PanelTitle title={stage() === "done" ? t("tunnel.added") : t("tunnel.creating")} />
        <StepLine s="create" label={t("tunnel.step_create", { name: names().name || "…" })} />
        <StepLine s="dns" label={t("tunnel.step_dns", { host: names().host || `${sub()}.${z()?.name ?? ""}` })} />
        <StepLine s="start" label={t("tunnel.step_start")} />
        <Text class="pt-1 text-[11px] text-text-secondary">{t("tunnel.after")}</Text>
        <If when={error()}>
          <Text class="text-[11px] text-destructive">{error()}</Text>
        </If>
        <View class="flex-row justify-end gap-2 pt-2">
          <If when={stage() === "done" || error()} else={<Button label={t("tunnel.background")} onPress={() => panel.set(null)} />}>
            <Button label={t("common.done")} primary onPress={() => panel.set(null)} testID="tunnel-done" />
          </If>
        </View>
      </If>

      <If when={stage() === "nodomain"}>
        <PanelTitle title={t("tunnel.title")} intro={t("tunnel.no_domain")} />
        <View class="flex-row items-center gap-2 pt-2">
          <Button label={t("tunnel.add_domain")} onPress={() => void openUrl("https://dash.cloudflare.com/?to=/:account/add-site")} />
          <View class="flex-1" />
          <Button label={t("common.cancel")} onPress={() => panel.set(null)} />
          <Button label={t("tunnel.use_tailscale")} primary onPress={() => panel.set("tailscale")} />
        </View>
      </If>
    </View>
  );
}

/** One route: address, type and source, state; test it, turn it off, remove it. Figma "连接 / 主机 · Tailscale 详情". */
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
    <If when={r()} else={<Text class="text-[13px] text-text-secondary">—</Text>}>
      {(route) => (
        <View testID="route-detail" class="gap-2">
          <View class="flex-row items-center gap-2 pb-2">
            <RouteIcon route={route()} size={28} />
            <Text class="text-[13px] font-semibold text-foreground">{routeTitle(route())}</Text>
          </View>
          <Group>
            <Row title={t("ts.address")} right={<Text class="font-mono text-[12px] text-text-secondary">{routeAddress(route().url)}</Text>} />
            <Row title={t("add.type")} right={<Text class="text-[12px] text-text-secondary">{note(route()) ?? routeTypeText(route().type)}</Text>} />
            <If when={route().label === "Tailscale"}>
              <Row title={t("ts.method")} right={<Text class="text-[12px] text-text-secondary">{route().source ?? t("routes.via_this_mac")}</Text>} />
            </If>
            <Row
              title={t("ts.status")}
              right={
                <View class="flex-row items-center gap-1">
                  <Dot tone={STATE_TONE[route().state]} />
                  <Text class={`text-[12px] ${route().state === "unreachable" ? "text-destructive" : "text-text-secondary"}`}>{t(`rstate.${route().state}`)}</Text>
                </View>
              }
              last
            />
          </Group>
          <If when={tested() !== null}>
            <Text class={`text-[11px] ${tested() ? "text-success" : "text-destructive"}`}>{tested() ? t("test.ok") : t("test.fail")}</Text>
          </If>
          <View class="flex-row items-center gap-2 pt-2">
            <Button label={t("common.test")} loading={busy()} onPress={() => void test()} testID="detail-test" />
            <Button label={route().off ? t("ts.enable") : t("ts.disable")} onPress={() => void act("route_set", { url: route().url, off: !route().off })} testID="detail-toggle" />
            <If when={route().manual || route().type === "tunnel"}>
              <Button label={t("routes.remove")} danger onPress={() => void removeRoute(route()).then(() => panel.set(null))} />
            </If>
            <View class="flex-1" />
            <Button label={t("common.done")} primary onPress={() => panel.set(null)} />
          </View>
        </View>
      )}
    </If>
  );
}
