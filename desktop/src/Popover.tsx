// The menu-bar popover. docs/design/desktop.md §4; Figma Desktop "菜单栏" (152:248) and its
// components: Popover / Header 147:97, Device Row (Popover) 147:121, Problem Row (Popover) 147:98,
// Popover / Menu Item 146:61. 320 wide, 6 padding, 12 radius; rows are 308 wide.
import { signal, Text, View } from "nsh";
import { Application } from "nsh/desktop";
import { t } from "nsh/i18n";
import { act, mode, onlineDevices, problems, serviceOn, setupDone, setupLeft, start, startError, state } from "./state";
import { Button, DeviceIcon, HostIcon, Icon, problemText, routeName, Tile, Toggle } from "./ui";
import { openPairing, openSettings } from "./windows";
import warn from "../assets/icons/error-warning-fill.svg";
import more from "../assets/icons/arrow-right-s-line.svg";

/** A menu row: 10 in, 3 above and below, 13/18; the shortcut in the tertiary text. */
function MenuItem(props: { label: string; shortcut: string; onPress: () => void; testID?: string }) {
  return (
    <View
      role="menuitem"
      testID={props.testID}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class="flex-row items-center rounded-[5px] px-2.5 py-[3px] hover:bg-fill-selected active:bg-fill-selected"
    >
      <Text class="flex-1 text-[13px] leading-[18px] text-foreground">{props.label}</Text>
      <Text class="text-[13px] leading-[18px] text-text-tertiary">{props.shortcut}</Text>
    </View>
  );
}

/** The hairline between sections: 10 in, 5 above and below. */
const Divider = () => (
  <View class="px-2.5 py-[5px]">
    <View class="h-px bg-hairline" />
  </View>
);

/** A message with one action: the 5% wash, 9 radius, 10 padding and gap, 4 in from the rows. */
function Message(props: { text: string; children: any; tone?: "problem"; testID?: string }) {
  return (
    <View class="px-1 py-0.5">
      <View testID={props.testID} class={`gap-2.5 rounded-[9px] p-2.5 ${props.tone === "problem" ? "bg-destructive-surface" : "bg-fill-hover"}`}>
        <Text class="text-[13px] leading-[18px] text-foreground">{props.text}</Text>
        {props.children}
      </View>
    </View>
  );
}

/** An online device: 10 in, 5 above and below, a 26 tile with the 30 icon; name and route at 13/18. */
function DeviceRow(props: { name: string; route: string | null }) {
  const hovered = signal(false);
  return (
    <View onMouseEnter={() => hovered.set(true)} onMouseLeave={() => hovered.set(false)} class="flex-row items-center gap-2.5 rounded-[6px] px-2.5 py-[5px]">
      <Tile size={26}>
        <DeviceIcon device={{ name: props.name }} size={30} hover={hovered()} />
      </Tile>
      <View class="flex-1 flex-row items-center gap-[5px]">
        <Text class="line-clamp-1 text-[13px] leading-[18px] text-foreground">{props.name}</Text>
        <Text class="text-[13px] leading-[18px] text-text-secondary">· {routeName(props.route)}</Text>
      </View>
    </View>
  );
}

export function Popover() {
  const st = () => state();
  const hostHover = signal(false);
  const port = () => st()?.status?.port ?? 7600;
  const portError = () => st()?.status?.problems.find((p) => p.code === "port_in_use");
  const failed = () => !st()?.running && mode() === "failed";
  const statusLine = () =>
    !st()?.running ? (mode() === "starting" ? t("service.starting") : t("service.error")) : portError() ? t("service.error") : serviceOn() ? t("service.running", { port: port() }) : t("service.off");
  const others = () => problems().filter((p) => p.code !== "port_in_use");
  const firstRun = () => serviceOn() && !setupDone() && setupLeft() > 0;
  const noDevices = () => serviceOn() && (st()?.status?.paired ?? 0) === 0 && !firstRun();
  const fix = () => void act(others()[0].code === "route_down" ? "route_test" : "tunnel_check", { url: others()[0].url, wait: 10 });
  return (
    <View testID="popover" class="w-[320px] rounded-xl border border-hairline bg-popup p-1.5">
      <View onMouseEnter={() => hostHover.set(true)} onMouseLeave={() => hostHover.set(false)} class="flex-row items-center gap-2.5 px-2.5 py-2">
        <Tile size={32}>
          <HostIcon kind={st()?.status?.host.kind} size={36} hover={hostHover()} />
        </Tile>
        <View class="flex-1 gap-px">
          <Text class="line-clamp-1 text-[14px] leading-[19px] font-semibold text-foreground">{st()?.status?.host.name ?? "Oarlo"}</Text>
          <Text class={`line-clamp-1 text-[11px] leading-[14px] ${portError() || failed() ? "text-destructive" : "text-text-secondary"}`}>{statusLine()}</Text>
        </View>
        <Toggle on={serviceOn()} label={t("service.switch")} testID="service" disabled={!st()?.running} onChange={(on) => void act("service_set", { on })} />
      </View>
      <Divider />

      <If when={failed()}>
        <Message text={startError() ?? t("service.stopped")} tone="problem">
          <Button label={t("common.retry")} kind="prominent" wide onPress={() => void start()} />
        </Message>
      </If>

      <If when={portError()}>
        {(p) => (
          <Message text={t("service.port_in_use", { port: p().port ?? port() })} tone="problem">
            <View class="flex-row gap-2">
              <Button label={t("service.change_port")} onPress={() => openSettings("general")} />
              <Button label={t("common.retry")} onPress={() => void act("port_set", { port: port() })} />
            </View>
          </Message>
        )}
      </If>

      <If when={st()?.running && !serviceOn()}>
        <Message text={t("service.off_body")}>
          <Button label={t("service.start")} kind="prominent" wide onPress={() => void act("service_set", { on: true })} testID="start" />
        </Message>
      </If>

      <If when={others().length > 0}>
        <View class="px-1 py-0.5">
          <View testID="problem" class="gap-1.5 rounded-lg bg-destructive-surface px-2.5 pb-[9px] pt-2">
            <View class="flex-row items-start gap-1.5">
              <View class="pt-px">
                <Icon src={warn} class="h-3.5 w-3.5 tint-destructive" />
              </View>
              <Text class="flex-1 text-[12px] leading-4 text-foreground">{problemText(others()[0])}</Text>
            </View>
            <View class="flex-row items-center gap-3 pl-5">
              <Text role="button" onPress={fix} class="text-[12px] leading-4 font-semibold text-foreground active:opacity-60">
                {t("common.check_again")}
              </Text>
              <View class="flex-1" />
              <If when={others().length > 1}>
                <View role="button" onPress={() => openSettings("overview")} class="flex-row items-center gap-0.5 active:opacity-60">
                  <Text class="text-[11px] leading-[14px] text-text-secondary">{t("pop.more_issues", { n: others().length - 1 })}</Text>
                  <Icon src={more} class="h-3 w-3 tint-text-secondary" />
                </View>
              </If>
            </View>
          </View>
        </View>
      </If>

      <If when={firstRun()}>
        <Message text={t("pop.setup_left", { n: setupLeft() })}>
          <Button label={t("pop.continue_setup")} kind="prominent" wide onPress={() => openSettings("overview")} testID="continue-setup" />
        </Message>
      </If>

      <If when={noDevices()}>
        <Message text={t("pop.no_devices")}>
          <Button label={t("menu.pair")} kind="prominent" wide onPress={openPairing} />
        </Message>
      </If>

      <If when={serviceOn() && (st()?.status?.paired ?? 0) > 0}>
        <If when={others().length > 0}>
          <Divider />
        </If>
        <View class="px-2.5 py-[3px]">
          <Text class="text-[11px] leading-[14px] font-semibold text-text-tertiary">{t("pop.devices")}</Text>
        </View>
        <If when={onlineDevices().length > 0} else={<Text class="px-2.5 py-[5px] text-[13px] leading-[18px] text-text-secondary">{t("pop.no_devices_online")}</Text>}>
          <Each of={onlineDevices().slice(0, 3)} key={(d) => d.id}>
            {(d) => <DeviceRow name={d().name} route={d().route} />}
          </Each>
        </If>
      </If>
      <Divider />

      <MenuItem label={t("menu.pair")} shortcut="⌘N" onPress={openPairing} testID="menu-pair" />
      <MenuItem label={t("menu.open")} shortcut="⌘," onPress={() => openSettings()} testID="menu-open" />
      <MenuItem label={t("menu.quit")} shortcut="⌘Q" onPress={() => Application.quit()} testID="menu-quit" />
    </View>
  );
}
