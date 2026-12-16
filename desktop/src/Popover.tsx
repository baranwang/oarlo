// The menu-bar popover, 320 wide. docs/design/desktop.md §4; Figma Desktop "菜单栏".
import { Text, View } from "nsh";
import { Application } from "nsh/desktop";
import { t } from "nsh/i18n";
import { act, mode, onlineDevices, problems, serviceOn, setupDone, setupLeft, start, startError, state } from "./state";
import { Button, DeviceIcon, HostIcon, Link, problemText, routeName, Toggle } from "./ui";
import { openPairing, openSettings } from "./windows";

function MenuItem(props: { label: string; shortcut: string; onPress: () => void; testID?: string }) {
  return (
    <View role="button" testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress} class="h-6 flex-row items-center rounded-[4px] px-2 hover:bg-fill-hover active:bg-fill-selected">
      <Text class="flex-1 text-[13px] text-foreground">{props.label}</Text>
      <Text class="text-[12px] text-text-tertiary">{props.shortcut}</Text>
    </View>
  );
}

const Divider = () => <View class="mx-2 my-1 h-px bg-hairline" />;

/** A wash box with a line of text and one button. */
function Callout(props: { text: string; children: any; tone?: "problem" }) {
  return (
    <View class={`gap-2 rounded-[8px] px-3 py-2.5 ${props.tone === "problem" ? "bg-destructive-surface" : "bg-fill-hover"}`}>
      <Text class="text-[13px] text-foreground">{props.text}</Text>
      {props.children}
    </View>
  );
}

export function Popover() {
  const st = () => state();
  const port = () => st()?.status?.port ?? 7600;
  const portError = () => st()?.status?.problems.find((p) => p.code === "port_in_use");
  const statusLine = () =>
    !st()?.running ? (mode() === "starting" ? t("service.starting") : t("service.error")) : portError() ? t("service.error") : serviceOn() ? t("service.running", { port: port() }) : t("service.off");
  const others = () => problems().filter((p) => p.code !== "port_in_use");
  const firstRun = () => serviceOn() && !setupDone() && setupLeft() > 0;
  const noDevices = () => serviceOn() && (st()?.status?.paired ?? 0) === 0 && !firstRun();
  return (
    <View testID="popover" class="w-[320px] gap-1 p-1.5">
      <View class="flex-row items-center gap-2.5 px-2 py-2">
        <HostIcon kind={st()?.status?.host.kind} />
        <View class="flex-1">
          <Text class="line-clamp-1 text-[13px] font-semibold text-foreground">{st()?.status?.host.name ?? "Oarlo"}</Text>
          <Text class={`line-clamp-1 text-[11px] ${portError() || (!st()?.running && mode() === "failed") ? "text-destructive" : "text-text-secondary"}`}>{statusLine()}</Text>
        </View>
        <Toggle on={serviceOn()} label={t("service.switch")} testID="service" disabled={!st()?.running} onChange={(on) => void act("service_set", { on })} />
      </View>
      <Divider />

      <If when={!st()?.running && mode() === "failed"}>
        <Callout text={startError() ?? t("service.stopped")} tone="problem">
          <View class="flex-row gap-2">
            <Button label={t("common.retry")} primary onPress={() => void start()} />
          </View>
        </Callout>
      </If>

      <If when={portError()}>
        {(p) => (
          <Callout text={t("service.port_in_use", { port: p().port ?? port() })} tone="problem">
            <View class="flex-row gap-2">
              <Button label={t("service.change_port")} onPress={() => openSettings("general")} />
              <Button label={t("common.retry")} onPress={() => void act("port_set", { port: port() })} />
            </View>
          </Callout>
        )}
      </If>

      <If when={st()?.running && !serviceOn()}>
        <Callout text={t("service.off_body")}>
          <Button label={t("service.start")} primary wide onPress={() => void act("service_set", { on: true })} testID="start" />
        </Callout>
      </If>

      <If when={others().length > 0}>
        <View testID="problem" class="gap-1 rounded-[8px] bg-destructive-surface px-3 py-2">
          <View class="flex-row gap-2">
            <View class="mt-0.5 h-3.5 w-3.5 items-center justify-center rounded-full bg-destructive">
              <Text class="text-[9px] font-bold text-white">!</Text>
            </View>
            <Text class="flex-1 text-[12px] text-foreground">{problemText(others()[0])}</Text>
          </View>
          <View class="flex-row items-center gap-3 pl-5">
            <Text role="button" onPress={() => void act(others()[0].code === "tunnel_down" ? "tunnel_check" : "route_test", { url: others()[0].url, wait: 10 })} class="text-[12px] font-semibold text-foreground active:opacity-60">
              {t("common.check_again")}
            </Text>
            <If when={others().length > 1}>
              <Link label={t("pop.more_issues", { n: others().length - 1 })} onPress={() => openSettings("overview")} />
            </If>
          </View>
        </View>
      </If>

      <If when={firstRun()}>
        <Callout text={t("pop.setup_left", { n: setupLeft() })}>
          <Button label={t("pop.continue_setup")} primary wide onPress={() => openSettings("overview")} testID="continue-setup" />
        </Callout>
      </If>

      <If when={noDevices()}>
        <Callout text={t("pop.no_devices")}>
          <Button label={t("menu.pair")} primary wide onPress={openPairing} />
        </Callout>
      </If>

      <If when={serviceOn() && (st()?.status?.paired ?? 0) > 0}>
        <View class="gap-0.5 px-2 pt-1">
          <Text class="text-[11px] text-text-tertiary">{t("pop.devices")}</Text>
          <If when={onlineDevices().length > 0} else={<Text class="py-1 text-[13px] text-text-secondary">{t("pop.no_devices_online")}</Text>}>
            <Each of={onlineDevices().slice(0, 3)} key={(d) => d.id}>
              {(d) => (
                <View class="h-7 flex-row items-center gap-2.5">
                  <DeviceIcon device={d()} />
                  <Text class="line-clamp-1 flex-1 text-[13px] text-foreground">
                    {d().name}
                    <Text class="text-text-secondary"> · {routeName(d().route)}</Text>
                  </Text>
                </View>
              )}
            </Each>
          </If>
        </View>
      </If>
      <Divider />

      <MenuItem label={t("menu.pair")} shortcut="⌘N" onPress={openPairing} testID="menu-pair" />
      <MenuItem label={t("menu.open")} shortcut="⌘," onPress={() => openSettings()} testID="menu-open" />
      <MenuItem label={t("menu.quit")} shortcut="⌘Q" onPress={() => Application.quit()} testID="menu-quit" />
    </View>
  );
}
