// Managing hosts on this device: the list, a host's details and routes, one route.
// docs/design/mobile.md §4.4, §4.5.
import { Scroll, signal, Text, View } from "nsh";
import { AlertDialog, Input } from "nsh/base";
import { t } from "nsh/i18n";
import {
  connectHost, device, hostById, hostName, hosts, links, moveHost, moveRoute, removeHost, renameDevice, renameHost,
  requests, type Route, routeTests, setRouteOff, testRoute,
} from "./hosts";
import up from "../assets/icons/arrow-up-s-line.svg";
import down from "../assets/icons/arrow-down-s-line.svg";
import { ago, Button, HostMark, Icon, linkText, nav, Page, Row, routeTypeText, Section } from "./ui";

const date = (ms: number) => new Date(ms).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });

function MoveButtons(props: { onMove: (by: number) => void; label: string }) {
  return (
    <View class="flex-row gap-1">
      <View role="button" accessibilityLabel={`${props.label} ↑`} onPress={() => props.onMove(-1)} class="active:opacity-60">
        <Icon src={up} />
      </View>
      <View role="button" accessibilityLabel={`${props.label} ↓`} onPress={() => props.onMove(1)} class="active:opacity-60">
        <Icon src={down} />
      </View>
    </View>
  );
}

export function Hosts() {
  // shortcut: order is changed with up/down buttons in edit mode, not by dragging; add drag once NSH lists support reordering.
  const editing = signal(false);
  const name = signal(device()?.name ?? "");
  const waiting = (id: string) => Object.keys(requests()[id] ?? {}).length;
  return (
    <Page
      title={t("hosts.title")}
      testID="hosts-page"
      right={<Text role="button" testID="edit-order" onPress={() => editing.set(!editing())} class="text-[17px] text-primary active:opacity-60">{editing() ? t("hosts.done") : t("hosts.edit")}</Text>}
    >
      <Scroll class="flex-1" contentClass="gap-2 pb-8">
        <Section footer={t("hosts.order_help")}>
          <Each of={hosts()} key={(h) => h.id}>
            {(h) => (
              <Row
                testID={`host-${h().id}`}
                title={hostName(h())}
                detail={linkText(h(), links()[h().id])}
                left={<HostMark kind={h().kind} />}
                onPress={editing() ? undefined : () => nav.push({ name: "host", id: h().id })}
                right={
                  <If when={editing()} else={<If when={waiting(h().id) > 0}><Text class="text-[15px] font-semibold text-amber-600">{waiting(h().id)}</Text></If>}>
                    <MoveButtons label={hostName(h())} onMove={(by) => moveHost(h().id, by)} />
                  </If>
                }
              />
            )}
          </Each>
          <Row testID="add-host" title={t("hosts.add")} onPress={() => nav.push({ name: "add" })} />
        </Section>
        <Section title={t("hosts.this_device")} footer={t("hosts.device_help")}>
          <View class="flex-row items-center gap-3 px-5 py-2">
            <Text class="text-[16px] text-foreground">{t("hosts.device_name")}</Text>
            <Input
              testID="device-name"
              value={name()}
              onChange={({ value }) => name.set(value)}
              onBlur={() => name().trim() !== device()?.name && void renameDevice(name())}
              onSubmit={() => void renameDevice(name())}
              class="flex-1 text-right text-[16px] text-muted-foreground"
            />
          </View>
        </Section>
      </Scroll>
    </Page>
  );
}

/** A route's state on this device. */
export function routeState(hostId: string, r: Route): string {
  if (r.off) return t("rstate.off");
  if (links()[hostId]?.route === r.url) return t("rstate.in_use");
  const test = routeTests()[r.url];
  if (test) return test.ok ? t("rstate.reachable") : t("rstate.unreachable");
  return links()[hostId]?.status === "online" ? t("rstate.reachable") : t("rstate.unreachable");
}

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
        { id: "ok", label: "OK", role: "default" },
      ],
    });
    if (r.action === "ok" && r.value != null) renameHost(props.id, r.value);
  };
  return (
    <If when={h()}>
      {(host) => (
        <Page title={hostName(host())} testID="host-detail">
          <Scroll class="flex-1" contentClass="gap-2 pb-8">
            <View class="items-center gap-1 py-4">
              <HostMark kind={host().kind} />
              <Text role="button" testID="rename-host" onPress={() => void rename()} class="text-[22px] font-semibold text-foreground">{hostName(host())}</Text>
              <Text class="text-[15px] text-muted-foreground">{linkText(host(), links()[props.id])}</Text>
              <If when={links()[props.id]?.error === "revoked"}>
                <Text class="px-6 text-center text-[13px] text-destructive">{t("err.revoked")}</Text>
                <Button small label={t("pair.again")} onPress={() => nav.push({ name: "add" })} testID="pair-again" />
              </If>
              <If when={links()[props.id]?.error === "identity"}>
                <Text class="px-6 text-center text-[13px] text-destructive">{`${t("err.identity_title")}. ${t("err.identity_body")}`}</Text>
              </If>
            </View>
            <Section title={t("detail.routes")} footer={t("detail.routes_help")}>
              <Each of={host().routes} key={(r) => r.url}>
                {(r) => (
                  <Row
                    testID={`route-${r().url}`}
                    title={r().label || routeTypeText(r().type)}
                    detail={`${r().url.replace(/^\w+:\/\//, "")} · ${routeState(props.id, r())}`}
                    onPress={ordering() ? undefined : () => nav.push({ name: "route", host: props.id, url: r().url })}
                    right={<If when={ordering()}><MoveButtons label={r().url} onMove={(by) => moveRoute(props.id, r().url, by)} /></If>}
                  />
                )}
              </Each>
              <If when={host().routes.length > 1}>
                <Row title={ordering() ? t("hosts.done") : t("detail.edit_order")} onPress={() => ordering.set(!ordering())} testID="edit-routes" />
              </If>
            </Section>
            <Section title={t("detail.agents")}>
              <Each of={host().agents ?? []}>
                {(a) => <Row title={a() === "codex" ? "Codex" : a() === "claude" ? "Claude Code" : a()} />}
              </Each>
            </Section>
            <Section title={t("detail.about")}>
              <Row title={t("field.paired")} right={<Text class="text-[15px] text-muted-foreground">{date(host().paired_at)}</Text>} />
              <If when={host().system}>
                <Row title={t("field.system")} right={<Text class="text-[15px] text-muted-foreground">{host().system}</Text>} />
              </If>
            </Section>
            <View class="px-5 pt-4">
              <Button label={t("remove.button")} danger onPress={() => void remove()} testID="remove-host" />
            </View>
          </Scroll>
        </Page>
      )}
    </If>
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
  return (
    <If when={r()}>
      {(route) => (
        <Page title={route().label || routeTypeText(route().type)} testID="route-detail">
          <Scroll class="flex-1" contentClass="gap-2 pb-8">
            <Section>
              <Row title={t("field.address")} detail={route().url} />
              <Row title={t("field.route_type")} right={<Text class="text-[15px] text-muted-foreground">{routeTypeText(route().type)}</Text>} />
              <Row title={t("field.status")} right={<Text testID="route-state" class="text-[15px] text-muted-foreground">{routeState(props.host, route())}</Text>} />
              <If when={last()}>
                <Row title={t("field.last_connected")} right={<Text class="text-[15px] text-muted-foreground">{ago(last()!)}</Text>} />
              </If>
            </Section>
            <Section footer={t("route.off_help")}>
              <Row title={t("route.test")} onPress={testing() ? undefined : () => void test()} testID="test-route" />
              <Row
                title={route().off ? t("route.turn_on") : t("route.turn_off")}
                danger={!route().off}
                onPress={() => {
                  setRouteOff(props.host, props.url, !route().off);
                  if (route().off === false && links()[props.host]?.status !== "online") void connectHost(props.host);
                }}
                testID="toggle-route"
              />
            </Section>
          </Scroll>
        </Page>
      )}
    </If>
  );
}
