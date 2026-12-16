// The app's styled layer (docs/design/README.md): screens compose these and write no
// colors, radii or font sizes of their own. Colors come from the theme in nsh.json.
import { createMotion, Image, split, Text, View } from "nsh";
import { Button as BaseButton, createNavStack, Input, NavPage } from "nsh/base";
import type { JSX } from "nsh";
import type { InputProps } from "nsh/base";
import type { Agent, Status } from "./bridge";

export type Route = { name: "sessions" } | { name: "chat"; id: string };
export const nav = createNavStack<Route>([{ name: "sessions" }]);

export const agentName = (a: Agent) => (a === "claude" ? "Claude" : "Codex");
export const statusText = (s: Status) => (s === "waiting" ? "Needs you" : s === "working" ? "Working" : "Idle");

// Lucide icons (ISC license), 24×24 strokes. Drawn black and tinted from a token.
const PATHS = {
  "arrow-up": '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  square: '<rect width="14" height="14" x="5" y="5" rx="2" fill="black"/>',
  "chevron-left": '<path d="m15 18-6-6 6-6"/>',
  terminal: '<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>',
  "file-pen":
    '<path d="M12.5 22H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v9.5"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M13.4 15.6a1 1 0 1 0-3-3l-5 5a2 2 0 0 0-.5.9l-.9 2.8a.5.5 0 0 0 .7.7l2.8-.9a2 2 0 0 0 .9-.5z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  wrench:
    '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  laptop:
    '<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"/>',
  "wifi-off":
    '<path d="M12 20h.01"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/><path d="M5 12.86a10 10 0 0 1 5.17-2.69"/><path d="M19 12.86a10 10 0 0 0-2-1.52"/><path d="M2 8.82a15 15 0 0 1 4.18-2.64"/><path d="M22 8.82a15 15 0 0 0-11.29-3.76"/><path d="m2 2 20 20"/>',
  "circle-alert": '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  "message-square": '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
} as const;
export type IconName = keyof typeof PATHS;

const svg = (name: IconName) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`,
  );

type Tone = "foreground" | "muted" | "primary" | "on-primary" | "attention" | "destructive" | "success";
const TINT: Record<Tone, string> = {
  foreground: "tint-foreground",
  muted: "tint-muted-foreground",
  primary: "tint-primary",
  "on-primary": "tint-primary-foreground",
  attention: "tint-attention",
  destructive: "tint-destructive",
  success: "tint-success",
};
const ICON_SIZE = { 16: "size-4", 20: "size-5", 24: "size-6" } as const;

export function Icon(props: { name: IconName; size?: 16 | 20 | 24; tone?: Tone }) {
  return <Image src={svg(props.name)} class={`${ICON_SIZE[props.size ?? 16]} ${TINT[props.tone ?? "foreground"]}`} />;
}

/** The system header on iOS and Android (a large title on the root page); a drawn one on the desktops and the web. */
export function Page(props: { title: string; right?: JSX.Element; children: JSX.Element }) {
  const root = () => nav.routes().length <= 1;
  const header = (
    <View class="min-h-14 flex-row items-center gap-1 border-b border-border bg-background px-2">
      <If
        when={!root()}
        else={<Text class="line-clamp-1 flex-1 px-2 text-2xl font-bold text-foreground">{props.title}</Text>}
      >
        <BaseButton
          onPress={() => nav.pop()}
          accessibilityLabel="Back"
          hitSlop={4}
          class="size-10 items-center justify-center rounded-full transition active:scale-95 active:bg-accent motion-reduce:active:scale-100"
        >
          <Icon name="chevron-left" size={24} tone="primary" />
        </BaseButton>
        <Text class="line-clamp-1 flex-1 text-lg font-semibold text-foreground">{props.title}</Text>
      </If>
      {props.right}
    </View>
  );
  return (
    <NavPage
      title={props.title}
      header={header}
      headerRight={props.right}
      headerLargeTitle={root()}
      headerClass="bg-background text-foreground tint-primary"
      class="flex-1 bg-background"
    >
      {props.children}
    </NavPage>
  );
}

const VARIANT = {
  primary: { box: "bg-primary active:bg-primary/85", text: "text-primary-foreground", icon: "on-primary" },
  secondary: { box: "bg-secondary active:bg-accent", text: "text-secondary-foreground", icon: "foreground" },
  ghost: { box: "active:bg-accent", text: "text-primary", icon: "primary" },
  danger: { box: "active:bg-accent", text: "text-destructive", icon: "destructive" },
} as const;
const SIZE = {
  md: { box: "min-h-11 gap-2 px-5", text: "text-base font-semibold" },
  sm: { box: "min-h-9 gap-1.5 px-3", text: "text-sm font-medium" },
} as const;

/** A capsule button. `class` is for layout only (flex, alignment). */
export function Button(props: {
  label: string;
  onPress: () => void;
  variant?: keyof typeof VARIANT;
  size?: keyof typeof SIZE;
  icon?: IconName;
  disabled?: boolean;
  testID?: string;
  class?: string;
}) {
  const v = () => VARIANT[props.variant ?? "secondary"];
  const s = () => SIZE[props.size ?? "md"];
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      class={`flex-row items-center justify-center rounded-full transition duration-150 active:scale-[0.97] disabled:opacity-40 motion-reduce:active:scale-100 ${v().box} ${s().box} ${props.class ?? ""}`}
    >
      <If when={props.icon}>{(name) => <Icon name={name()} tone={v().icon} />}</If>
      <Text class={`${s().text} ${v().text}`}>{props.label}</Text>
    </BaseButton>
  );
}

/** A round 36pt icon button with a 44pt hit area; `label` is what screen readers say. */
export function IconButton(props: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      hitSlop={4}
      class={`size-9 items-center justify-center rounded-full transition duration-150 active:scale-95 motion-reduce:active:scale-100 ${props.disabled ? "bg-muted" : "bg-primary active:bg-primary/85"}`}
    >
      <Icon name={props.icon} tone={props.disabled ? "muted" : "on-primary"} />
    </BaseButton>
  );
}

/** A text field: `lg` for forms, `md` for the chat composer (grows with its lines). */
export function Field(props: InputProps & { invalid?: boolean; size?: "lg" | "md" }) {
  const [own, rest] = split(props, ["invalid", "size", "class"]);
  const shape = () =>
    own.size === "md" ? "min-h-10 max-h-32 rounded-(--radius-card) px-4 py-2" : "min-h-12 rounded-(--radius) px-4 py-3";
  return (
    <Input
      {...rest}
      class={`border bg-card text-base text-foreground placeholder:text-muted-foreground focus:border-ring ${own.invalid ? "border-destructive" : "border-input"} ${shape()} ${own.class ?? ""}`}
    />
  );
}

/** A choice in a question: full width, a check when picked. */
export function Option(props: { label: string; description?: string; selected: boolean; onPress: () => void }) {
  return (
    <BaseButton
      accessibilityLabel={props.label}
      selected={props.selected}
      onPress={props.onPress}
      class={`min-h-11 flex-row items-center gap-3 rounded-(--radius) border px-3 py-2 transition duration-150 active:scale-[0.98] motion-reduce:active:scale-100 ${props.selected ? "border-primary bg-primary/10" : "border-transparent bg-secondary active:bg-accent"}`}
    >
      <View class="flex-1 gap-0.5">
        <Text class="text-sm font-medium text-foreground">{props.label}</Text>
        <If when={props.description}>{(d) => <Text class="text-xs text-muted-foreground">{d()}</Text>}</If>
      </View>
      <If when={props.selected}>
        <Icon name="check" tone="primary" />
      </If>
    </BaseButton>
  );
}

/** A pressable list row: 16pt inset, a hairline under it, an `accent` wash while pressed. */
export function ListRow(props: { label: string; onPress: () => void; testID?: string; children: JSX.Element }) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class="min-h-16 flex-row items-center gap-3 border-b border-border px-4 py-3 transition duration-100 active:bg-accent"
    >
      {props.children}
    </BaseButton>
  );
}

/** idle: a hollow ring; working: teal, pulsing; waiting: amber. */
export function StatusDot(props: { status: Status }) {
  const look = () =>
    props.status === "waiting"
      ? "bg-attention"
      : props.status === "working"
        ? "bg-primary animate-pulse motion-reduce:animate-none"
        : "border-2 border-muted-foreground/60";
  return <View class={`size-2.5 rounded-full ${look()}`} />;
}

export const statusTone = (s: Status) =>
  s === "waiting" ? "text-attention" : s === "working" ? "text-primary" : "text-muted-foreground";

export function CountBadge(props: { count: number }) {
  return (
    <If when={props.count > 0}>
      <View class="h-5 min-w-5 items-center justify-center rounded-full bg-attention px-1.5">
        <Text class="text-xs font-semibold tabular-nums text-attention-foreground">{String(props.count)}</Text>
      </View>
    </If>
  );
}

const NOTICE = {
  neutral: "bg-muted",
  attention: "bg-attention-surface",
  danger: "bg-muted",
} as const;

/** A one-line state strip: connection, a session's activity, an error. */
export function Notice(props: {
  tone?: keyof typeof NOTICE;
  lead?: JSX.Element;
  title: string;
  detail?: string;
  action?: JSX.Element;
}) {
  return (
    <View class={`min-h-11 flex-row items-center gap-3 px-4 py-2 transition duration-100 ${NOTICE[props.tone ?? "neutral"]}`}>
      {props.lead}
      <View class="flex-1 gap-0.5">
        <Text class={`text-sm ${props.tone === "danger" ? "text-destructive" : "text-foreground"}`}>{props.title}</Text>
        <If when={props.detail}>{(d) => <Text class="line-clamp-2 text-xs text-muted-foreground">{d()}</Text>}</If>
      </View>
      {props.action}
    </View>
  );
}

/** The surface of a request: it rises in when it arrives. */
export function Card(props: { testID?: string; children: JSX.Element }) {
  const motion = createMotion({ enter: "fadeInUp" });
  return (
    <View
      testID={props.testID}
      class="gap-3 rounded-(--radius-card) border border-attention bg-card p-4 corner-squircle"
      style={motion.style}
    >
      {props.children}
    </View>
  );
}

/** Monospace text in a quiet block: a command, a path. */
export function Code(props: { text: string }) {
  return (
    <View selectable class="rounded-(--radius-inset) bg-muted px-3 py-2">
      <Text class="line-clamp-6 font-mono text-sm text-foreground">
        {props.text}
      </Text>
    </View>
  );
}

export function Empty(props: { icon: IconName; title: string; body: string }) {
  return (
    <View class="items-center gap-2 px-8 py-12">
      <View class="mb-2 size-12 items-center justify-center rounded-full bg-muted">
        <Icon name={props.icon} size={24} tone="muted" />
      </View>
      <Text class="text-center text-base font-semibold text-foreground">{props.title}</Text>
      <Text class="text-center text-sm text-muted-foreground">{props.body}</Text>
    </View>
  );
}

export function ErrorText(props: { text: string }) {
  return (
    <View class="flex-row items-start gap-2">
      <Icon name="circle-alert" tone="destructive" />
      <Text class="flex-1 text-sm text-destructive">{props.text}</Text>
    </View>
  );
}
