// The root page: requests from every host, then sessions grouped by host.
// docs/design/mobile.md §2.1, §4.2; Figma Mobile "Home" and "连接 / 首页 · 在外面连不上主机".
import { Scroll, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { t } from "nsh/i18n";
import { allRequests, answer, type Host, type HostRequest, hostName, hosts, links, retryAll, type Session, sessions } from "./hosts";
import macbook from "../assets/icons/macbook-line.svg";
import { AgentMark, ago, Button, Chevron, CountBadge, describe, Icon, Kubai, linkText, nav, showChat, Page, permissionTitle, shortPath, SIDE, Spinner, StatusDot, statusText, steps, wide } from "./ui";

/** A host's live sessions, the newest first; those waiting on the user are in "Needs you". */
export function hostSessions(id: string): Session[] {
  return Object.values(sessions()[id] ?? {})
    .filter((s) => s.status !== "waiting" && !s.ended)
    .sort((a, b) => b.updated - a.updated);
}

/**
 * Hosts that can't be reached from where the phone is, though they have a private route:
 * the phone is away and not on the private network (no other host answers over one).
 */
export function awayHosts(): Host[] {
  const onPrivate = hosts().some((h) => {
    const l = links()[h.id];
    return l?.status === "online" && h.routes.find((r) => r.url === l.route)?.type === "private";
  });
  if (onPrivate) return [];
  return hosts().filter((h) => links()[h.id]?.status === "offline" && links()[h.id]?.error === "unreachable" && h.routes.some((r) => r.type === "private" && !r.off));
}

function NeedsYouCard(props: { r: HostRequest; count: number }) {
  const r = () => props.r;
  const s = () => sessions()[r().host]?.[r().session_id];
  const h = () => hosts().find((x) => x.id === r().host);
  const error = signal<string | null>(null);
  const act = (a: any) => answer(r().host, r().id, a).catch(() => error.set(t("err.answer")));
  const open = () => showChat(r().host, r().session_id);
  const what = () => (r().kind === "permission" ? permissionTitle(r()) : describe(r()));
  return (
    <View testID={`needs-${r().host}-${r().id}`} role="button" onPress={open} class="mx-5 gap-3 rounded-3xl bg-secondary p-4 active:opacity-80">
      <View class="flex-row items-center gap-3">
        <AgentMark agent={s()?.agent ?? "claude"} />
        <Text class="line-clamp-1 flex-1 text-body font-semibold text-foreground">{s()?.title || shortPath(s()?.cwd ?? "")}</Text>
        <CountBadge n={props.count} />
      </View>
      <Text class="line-clamp-1 text-footnote text-muted-foreground">
        {h() ? hostName(h()!) : ""}
        {" · "}
        <Text class="font-semibold text-attention-text">
          {t(`kind.${r().kind}`)} · {what()}
        </Text>
      </Text>
      <If when={r().kind === "permission"}>
        <Text class="line-clamp-3 font-mono text-footnote text-foreground">{describe(r())}</Text>
      </If>
      <If when={error()}>{(e) => <Text class="text-footnote text-destructive">{e()}</Text>}</If>
      <View class="flex-row justify-end gap-2">
        <If when={r().kind === "permission"} else={<Button small label={t("home.answer")} onPress={open} testID="answer" />}>
          <Button small label={t("perm.deny")} onPress={() => void act({ deny: "Denied from the phone" })} testID="deny" />
          <Button small label={t("perm.allow")} primary onPress={() => void act({ allow: true })} testID="allow" />
        </If>
      </View>
    </View>
  );
}

function SessionRow(props: { host: string; s: Session; dim?: boolean; last?: boolean }) {
  const s = () => props.s;
  return (
    <View
      role="button"
      testID={`session-${s().session_id}`}
      accessibilityLabel={s().title}
      onPress={() => showChat(props.host, s().session_id)}
      class={`flex-row items-center gap-3 py-3 pl-5 active:bg-secondary ${props.dim ? "opacity-40" : ""}`}
    >
      <View class="h-8 w-8 items-center justify-center">
        <AgentMark agent={s().agent} />
      </View>
      <View class="flex-1 ">
        <Text class="line-clamp-1 text-body text-foreground">{s().title || shortPath(s().cwd)}</Text>
        <Text class="line-clamp-1 text-subheadline text-muted-foreground">
          {s().agent === "codex" ? "Codex" : "Claude"} · {shortPath(s().cwd)}
        </Text>
      </View>
      <View class="items-end gap-2 pr-5">
        <Text class="text-caption text-muted-foreground">{ago(s().updated * 1000)}</Text>
        <View accessibilityLabel={statusText(s().status)}>
          <If when={s().status === "working"} else={<StatusDot status={s().status} />}>
            <Spinner class="h-4 w-4 tint-live" />
          </If>
        </View>
      </View>
      <If when={!props.last}>
        <View class="absolute bottom-0 left-16 right-0 h-px bg-border" />
      </If>
    </View>
  );
}

function HostGroup(props: { h: Host; single: boolean; away: boolean }) {
  const l = () => links()[props.h.id];
  const list = () => hostSessions(props.h.id);
  const offlineRow = (
    <View role="button" testID={`offline-${props.h.id}`} onPress={() => nav.push({ name: "host", id: props.h.id })} class="mx-5 flex-row items-center gap-2 rounded-3xl bg-secondary px-4 py-3 active:opacity-70">
      <StatusDot status="offline" />
      <Text class="line-clamp-1 flex-1 text-subheadline text-muted-foreground">
        <Text class="font-semibold text-foreground">{hostName(props.h)}</Text> · {linkText(props.h, l())}
      </Text>
      <Chevron />
    </View>
  );
  return (
    <If when={props.away || l()?.status !== "offline"} else={offlineRow}>
      <View class="gap-1 pt-3">
        <View class="flex-row items-center gap-2 px-5 pb-1">
          <If when={!props.single || props.away} else={<Text class="text-footnote font-semibold text-muted-foreground">{t("home.sessions")}</Text>}>
            <StatusDot status={props.away ? "offline" : (l()?.status ?? "connecting")} />
            <Text class="text-subheadline font-semibold text-foreground">{hostName(props.h)}</Text>
            <Text class="line-clamp-1 flex-1 text-subheadline text-muted-foreground">· {props.away ? t("link.unreachable") : linkText(props.h, l())}</Text>
          </If>
        </View>
        <If when={props.away}>
          <View testID={`away-${props.h.id}`} class="mx-5 mb-1 gap-1 rounded-3xl bg-secondary p-4">
            <Text class="text-body text-foreground">{t("home.away_title", { name: hostName(props.h) })}</Text>
            <Text class="text-footnote text-muted-foreground">{t("home.away_body")}</Text>
          </View>
        </If>
        <Each of={list()} key={(s) => s.session_id}>
          {(s, i) => <SessionRow host={props.h.id} s={s()} dim={props.away} last={i() === list().length - 1} />}
        </Each>
      </View>
    </If>
  );
}

export function HomeList() {
  const needs = () => allRequests();
  // One card per session: its oldest request, with how many wait in it.
  const cards = () => needs().filter((r, i, all) => all.findIndex((x) => x.host === r.host && x.session_id === r.session_id) === i);
  const countOf = (r: HostRequest) => needs().filter((x) => x.host === r.host && x.session_id === r.session_id).length;
  const away = () => awayHosts().map((h) => h.id);
  const allOffline = () => hosts().length > 0 && hosts().every((h) => links()[h.id]?.status === "offline") && away().length === 0;
  const problem = () => hosts().some((h) => links()[h.id]?.status === "offline");
  const empty = () => cards().length === 0 && hosts().every((h) => hostSessions(h.id).length === 0);
  return (
    <Scroll class="flex-1" contentClass="gap-3 pb-10">
      <If when={allOffline()}>
        <View class="mx-5 flex-row items-center gap-3 rounded-3xl bg-secondary px-4 py-3">
          <Text class="flex-1 text-subheadline text-foreground">{t("home.all_offline")}</Text>
          <Button small label={t("home.retry_now")} onPress={retryAll} testID="retry-all" />
        </View>
      </If>
      <View class={`gap-3 ${allOffline() ? "opacity-40" : ""}`}>
      <If when={cards().length > 0}>
        <Text class="px-9 pt-1 text-footnote font-semibold text-muted-foreground">{t("home.needs_you", { count: needs().length })}</Text>
        <Each of={cards()} key={(r) => `${r.host}/${r.id}`}>
          {(r) => <NeedsYouCard r={r()} count={countOf(r())} />}
        </Each>
      </If>
      <Each of={hosts()} key={(h) => h.id}>
        {(h) => <HostGroup h={h()} single={hosts().length === 1} away={away().includes(h().id)} />}
      </Each>
      <If when={empty() && !allOffline()}>
        <View testID="empty" class="items-center gap-3 px-10 pt-20">
          <Kubai name="messages" size={steps(14)} />
          <Text class="text-body font-semibold text-foreground">{t("home.empty_title")}</Text>
          <Text class="text-center text-subheadline text-muted-foreground">{t("home.empty_body")}</Text>
        </View>
      </If>
      </View>
    </Scroll>
  );
}

/** Where no chat is open beside the list (`wide()`). */
function NoChat() {
  return (
    <View testID="no-chat" class="flex-1 items-center justify-center gap-3 px-10">
      <Kubai name="messages" size={steps(14)} />
      <Text class="text-center text-subheadline text-muted-foreground">{t("home.pick")}</Text>
    </View>
  );
}

/** The sessions' column and what is beside it: a chat, or "pick one" (`wide()`). */
export function Split(props: { children: JSX.Element }) {
  return (
    <View class="flex-1 flex-row">
      <View class={`w-${SIDE} border-r border-border`}>
        <HomeList />
      </View>
      <View class="flex-1">{props.children}</View>
    </View>
  );
}

export function Home() {
  const problem = () => hosts().some((h) => links()[h.id]?.status === "offline");
  return (
    <Page
      title={t("app.title")}
      large
      full
      testID="home"
      actions={[
        // A host that can't be reached marks the hosts button.
        { key: "hosts", label: t("hosts.title"), symbol: problem() ? "laptopcomputer.trianglebadge.exclamationmark" : "laptopcomputer", onPress: () => nav.push({ name: "hosts" }) },
      ]}
    >
      <If when={wide()} else={<HomeList />}>
        <Split><NoChat /></Split>
      </If>
    </Page>
  );
}
