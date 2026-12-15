import { Text, View } from "nsh";
import { createNavStack, NavPage } from "nsh/base";
import type { JSX } from "nsh";
import type { Agent, Status } from "./bridge";

export type Route = { name: "sessions" } | { name: "chat"; id: string };
export const nav = createNavStack<Route>([{ name: "sessions" }]);

/**
 * A page with a title and optional trailing actions: the system header on iOS and
 * Android, a drawn one on the desktops and the web.
 */
export function Page(props: { title: string; right?: JSX.Element; children: JSX.Element }) {
  const header = (
    <View class="h-12 flex-row items-center gap-3 border-b border-border px-4">
      <If when={nav.routes().length > 1}>
        <Text role="button" onPress={() => nav.pop()} class="text-primary active:opacity-60">
          Back
        </Text>
      </If>
      <Text class="line-clamp-1 flex-1 text-[17px] font-semibold text-foreground">
        {props.title}
      </Text>
      {props.right}
    </View>
  );
  return (
    <NavPage title={props.title} header={header} headerRight={props.right} class="flex-1 bg-background">
      {props.children}
    </NavPage>
  );
}

/** A pressable pill: `primary` filled, otherwise outlined. */
export function Pill(props: { label: string; onPress: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; testID?: string }) {
  const tone = () =>
    props.primary
      ? "bg-primary border-primary"
      : props.danger
        ? "border-destructive"
        : "border-border";
  const text = () => (props.primary ? "text-primary-foreground" : props.danger ? "text-destructive" : "text-foreground");
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityLabel={props.label}
      onPress={() => !props.disabled && props.onPress()}
      class={`items-center justify-center rounded-full border px-4 py-2 active:opacity-60 ${tone()} ${props.disabled ? "opacity-40" : ""}`}
    >
      <Text class={`text-[15px] font-medium ${text()}`}>{props.label}</Text>
    </View>
  );
}

export const agentName = (a: Agent) => (a === "claude" ? "Claude" : "Codex");

export function StatusDot(props: { status: Status }) {
  const color = () => (props.status === "waiting" ? "bg-amber-500" : props.status === "working" ? "bg-green-500" : "bg-neutral-400");
  return <View class={`h-2 w-2 rounded-full ${color()}`} />;
}

export const statusText = (s: Status) => (s === "waiting" ? "Needs you" : s === "working" ? "Working" : "Idle");
