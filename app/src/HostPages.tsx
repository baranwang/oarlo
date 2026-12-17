// Managing hosts on this device: the list, a host's details and routes, one route.
// docs/design/mobile.md §2.1, §4.4, §4.5; Figma Mobile "Hosts" and "连接 / 主机详情 · Tailscale 线路".
import { Scroll, signal, Text, View } from "nsh";
import { AlertDialog, Dialog } from "nsh/base";
import { t } from "nsh/i18n";
import {
  connectHost, device, hostById, hostName, hosts, links, moveHost, moveRoute, removeHost, renameDevice, renameHost,
  requests, type Route, routeTests, setRouteOff, testRoute,
} from "./hosts";
import add from "../assets/icons/add-line.svg";
import edit from "../assets/icons/edit-line.svg";
import {
  ago, Brand, Button, Chevron, CountBadge, HostMark, Icon, Kubai, KubaiTaps, linkText, nav, Page, Row, RouteIcon, routeAddress, routeTitle, tapCounter,
  routeTypeText, ReorderList, Section, Spinner, StatusDot, steps } from "./ui";

const date = (ms: number) => new Date(ms).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });

/** "● Online · Local network" under a host's name. */
function LinkLine(props: { id: string; center?: boolean }) {
  const h = () => hostById(props.id)!;
  return (
    <View class={`flex-row items-center gap-2 ${props.center ? "justify-center" : ""}`}>
      <StatusDot status={links()[props.id]?.status ?? "connecting"} />
      <Text class={`line-clamp-1 ${props.center ? "text-subheadline" : "text-footnote"} text-muted-foreground`}>{linkText(h(), links()[props.id])}</Text>
    </View>
  );
}

export function Hosts() {
  const editing = signal(false);
  const waiting = (id: string) => Object.keys(requests()[id] ?? {}).length;
  const rename = async () => {
    const r = await AlertDialog.show({
      title: t("hosts.device_name"),
      description: t("hosts.device_help"),
      input: { defaultValue: device()?.name ?? "" },
      actions: [
        { id: "cancel", label: t("remove.cancel"), role: "cancel" },
        { id: "ok", label: t("common.ok"), role: "default" },
      ],
    });
    if (r.action === "ok" && r.value != null) await renameDevice(r.value);
  };
  return (
    <Page
      title={t("hosts.title")}
      large
      testID="hosts-page"
      actions={[{ key: "edit-order", label: editing() ? t("hosts.done") : t("hosts.edit"), system: editing() ? "done" : "edit", onPress: () => editing.set(!editing()) }]}
    >
      <Scroll class="flex-1" contentClass="gap-4 pb-10 pt-2">
        <Section footer={editing() ? t("hosts.order_help") : undefined}>
          <ReorderList items={hosts()} key={(h) => h.id} label={hostName} onMove={moveHost}>
            {(h, handle) => {
              const { taps, tapped } = tapCounter();
              return (
              <View role={editing() ? undefined : "button"} testID={`host-${h.id}`} accessibilityLabel={hostName(h)} onPress={editing() ? undefined : tapped(() => nav.push({ name: "host", id: h.id }))} class="flex-row items-center gap-3 px-4 py-3 active:bg-border">
                <KubaiTaps.Provider value={taps}>
                  <HostMark kind={h.kind} />
                </KubaiTaps.Provider>
                <View class="flex-1 ">
                  <Text class="line-clamp-1 text-body text-foreground">{hostName(h)}</Text>
                  <LinkLine id={h.id} />
                </View>
                <If when={editing()} else={<If when={waiting(h.id) > 0}><CountBadge n={waiting(h.id)} /></If>}>
                  {handle}
                </If>
                <If when={!editing()}>
                  <Chevron />
                </If>
                <View class="absolute bottom-0 left-16 right-0 h-px bg-border" />
              </View>
              );
            }}
          </ReorderList>
          <Row testID="add-host" title={t("hosts.add")} left={<View class="h-9 w-9 items-center justify-center"><Icon src={add} class="h-6 w-6 tint-foreground" /></View>} onPress={() => nav.push({ name: "add" })} last />
        </Section>
        <Section title={t("hosts.this_device")} footer={t("hosts.device_help")}>
          <Row testID="device-name" title={t("hosts.device_name")} value={device()?.name ?? ""} chevron onPress={() => void rename()} last />
        </Section>
      </Scroll>
    </Page>
  );
}

/** A route's state on this device: "In use", "Reachable", "Unreachable", "Off". */
export function routeState(hostId: string, r: Route): "in_use" | "reachable" | "unreachable" | "off" {
  if (r.off) return "off";
  if (links()[hostId]?.route === r.url) return "in_use";
  const test = routeTests()[r.url];
  if (test) return test.ok ? "reachable" : "unreachable";
  return links()[hostId]?.status === "online" ? "reachable" : "unreachable";
}

const STATE_CLASS = { in_use: "text-success", reachable: "text-muted-foreground", unreachable: "text-destructive", off: "text-muted-foreground" } as const;

export function HostDetail(props: { id: string }) {
  const h = () => hostById(props.id);
  const ordering = signal(false);
  const remove = async () => {
    const r = await AlertDialog.show({
      title: t("remove.title", { name: hostName(h()!) }),
      description: t("remove.body"),
      actions: [
        { id: "cancel", label: t("remove.cancel"), role: "cancel" },
        { id: "remove", label: t("remove.confirm"), role: "destructive" },
      ],
    });
    if (r.action !== "remove") return;
    nav.popToRoot();
    await removeHost(props.id);
  };
  const rename = async () => {
    const r = await AlertDialog.show({
      title: t("field.name"),
      input: { defaultValue: hostName(h()!) },
      actions: [
        { id: "cancel", label: t("remove.cancel"), role: "cancel" },
        { id: "ok", label: t("common.ok"), role: "default" },
      ],
    });
    if (r.action === "ok" && r.value != null) renameHost(props.id, r.value);
  };
  return (
    <If when={h()}>
      {(host) => (
        <Page title="" testID="host-detail">
          <Scroll class="flex-1" contentClass="gap-4 pb-10">
            <View class="items-center gap-1 px-5 pb-2">
              <HostMark kind={host().kind} large />
              <View role="button" testID="rename-host" accessibilityLabel={t("field.name")} onPress={() => void rename()} class="mt-2 flex-row items-center gap-2 active:opacity-60">
                <Text class="text-title-2 font-bold text-foreground">{hostName(host())}</Text>
                <Icon src={edit} class="h-4 w-4 tint-muted-foreground" />
              </View>
              <LinkLine id={props.id} center />
              <If when={links()[props.id]?.error === "revoked"}>
                <Text class="pt-2 text-center text-footnote text-destructive">{t("err.revoked")}</Text>
                <Button small label={t("pair.again")} onPress={() => nav.push({ name: "add" })} testID="pair-again" />
              </If>
              <If when={links()[props.id]?.error === "identity"}>
                <Text class="pt-2 text-center text-footnote text-destructive">{`${t("err.identity_title")}. ${t("err.identity_body")}`}</Text>
              </If>
            </View>
            <View class="flex-row items-center px-9 pt-2">
              <Text class="flex-1 text-title-3 font-semibold text-foreground">{t("detail.routes")}</Text>
              <If when={host().routes.length > 1}>
                <Text role="button" testID="edit-routes" onPress={() => ordering.set(true)} class="text-footnote font-semibold text-foreground active:opacity-60">
                  {t("detail.edit_order")}
                </Text>
              </If>
            </View>
            <Section testID="routes">
              <Each of={host().routes} key={(r) => r.url}>
                {(r, i) => (
                  <Row
                    testID={`route-${r().url}`}
                    title={routeTitle(r())}
                    detail={routeAddress(r().url)}
                    mono
                    left={<View class="h-9 w-9 items-center justify-center"><RouteIcon route={r()} /></View>}
                    right={<Text class={`text-subheadline ${STATE_CLASS[routeState(props.id, r())]}`}>{t(`rstate.${routeState(props.id, r())}`)}</Text>}
                    chevron
                    onPress={() => nav.push({ name: "route", host: props.id, url: r().url })}
                    last={i() === host().routes.length - 1}
                  />
                )}
              </Each>
            </Section>
            <Text class="px-9 text-footnote text-muted-foreground">{t("detail.routes_help")}</Text>
            <If when={(host().agents ?? []).length > 0}>
              <Section title={t("detail.agents")}>
                <Each of={host().agents ?? []}>
                  {(a, i) => (
                    <Row
                      title={a() === "codex" ? "Codex" : a() === "claude" ? "Claude Code" : a()}
                      left={<View class="h-9 w-9 items-center justify-center"><Brand name={a() === "codex" ? "codex" : "claude"} /></View>}
                      last={i() === (host().agents ?? []).length - 1}
                    />
                  )}
                </Each>
              </Section>
            </If>
            <Section title={t("detail.about")}>
              <Row title={t("field.paired")} value={date(host().paired_at)} last={!host().system} />
              <If when={host().system}>
                <Row title={t("field.system")} value={host().system} last />
              </If>
            </Section>
            <View class="px-5 pt-2">
              <Button label={t("remove.button")} danger onPress={() => void remove()} testID="remove-host" />
            </View>
          </Scroll>
          <RouteOrderSheet host={props.id} open={ordering()} onClose={() => ordering.set(false)} />
        </Page>
      )}
    </If>
  );
}

/** "Edit order": the host's routes in a sheet, each dragged by its handle; the phone tries them top down. */
function RouteOrderSheet(props: { host: string; open: boolean; onClose: () => void }) {
  const routes = () => hostById(props.host)?.routes ?? [];
  return (
    <Dialog open={props.open} presentation="pageSheet" closeOnSwipe={false} animation="slide" class="flex-1 bg-background" onOpenChange={({ open }) => !open && props.onClose()}>
      <If when={props.open}>
        <View testID="route-order" class="flex-1 bg-background">
          <View class="h-14 flex-row items-center px-5">
            <View class="flex-1" />
            <Text class="text-body font-semibold text-foreground">{t("detail.edit_order")}</Text>
            <View class="flex-1 items-end">
              <Text role="button" testID="route-order-done" onPress={props.onClose} class="text-body font-semibold text-brand active:opacity-60">{t("hosts.done")}</Text>
            </View>
          </View>
          <Scroll class="flex-1" contentClass="gap-4 pb-10 pt-2">
            <Section>
              <ReorderList items={routes()} key={(r) => r.url} label={routeTitle} onMove={(url, to) => moveRoute(props.host, url, to)}>
                {(r, handle, last) => (
                  <Row title={routeTitle(r)} detail={routeAddress(r.url)} mono left={<View class="h-9 w-9 items-center justify-center"><RouteIcon route={r} /></View>} right={handle} last={last} />
                )}
              </ReorderList>
            </Section>
            <Text class="px-9 text-footnote text-muted-foreground">{t("order.routes_help")}</Text>
          </Scroll>
        </View>
      </If>
    </Dialog>
  );
}

export function RouteDetail(props: { host: string; url: string }) {
  const r = () => hostById(props.host)?.routes.find((x) => x.url === props.url);
  const testing = signal(false);
  const test = async () => {
    testing.set(true);
    await testRoute(props.host, props.url);
    testing.set(false);
  };
  const last = () => (links()[props.host]?.route === props.url ? links()[props.host]?.seen : routeTests()[props.url]?.ok ? routeTests()[props.url].at : undefined);
  const lastText = (ms: number) => {
    const d = new Date(ms);
    const today = new Date().toDateString() === d.toDateString();
    const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return today ? t("time.today_at", { time }) : `${date(ms)} ${time}`;
  };
  return (
    <If when={r()}>
      {(route) => (
        <Page title={routeTitle(route())} testID="route-detail">
          <Scroll class="flex-1" contentClass="gap-4 pb-10 pt-2">
            <Section>
              <Row title={t("field.address")} right={<Text class="font-mono text-footnote text-muted-foreground">{routeAddress(route().url)}</Text>} />
              <Row title={t("field.route_type")} value={route().label && route().label !== "This computer" ? `${routeTypeText(route().type)} · ${route().label}` : routeTypeText(route().type)} />
              <Row title={t("field.status")} right={<Text testID="route-state" class={`text-body ${STATE_CLASS[routeState(props.host, route())]}`}>{t(`rstate.${routeState(props.host, route())}`)}</Text>} last={!last()} />
              <If when={last()}>
                <Row title={t("field.last_connected")} value={lastText(last()!)} last />
              </If>
            </Section>
            <Section footer={t("route.off_help")}>
              <Row
                title={t("route.test")}
                left={<Kubai name="radar" size={steps(6)} />}
                right={<If when={testing()}><Spinner /></If>}
                onPress={testing() ? undefined : () => void test()}
                testID="test-route"
              />
              <Row
                title={route().off ? t("route.turn_on") : t("route.turn_off")}
                left={<Kubai name="ban" size={steps(6)} />}
                onPress={() => {
                  const off = !route().off;
                  setRouteOff(props.host, props.url, off);
                  if (!off && links()[props.host]?.status !== "online") void connectHost(props.host);
                }}
                testID="toggle-route"
                last
              />
            </Section>
          </Scroll>
        </Page>
      )}
    </If>
  );
}
