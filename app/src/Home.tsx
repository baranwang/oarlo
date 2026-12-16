// The root page: requests from every host, then sessions grouped by host.
// docs/design/mobile.md §4.2.
import { signal, Scroll, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { allRequests, answer, type Host, type HostRequest, hostName, hosts, links, retryAll, type Session, sessions } from "./hosts";
import macbook from "../assets/icons/macbook-line.svg";
import { AgentMark, ago, Button, Icon, linkText, nav, requestLine, shortPath, StatusDot, statusText, describe } from "./ui";

/** A host's live sessions, the newest first; those waiting on the user are in "Needs you". */
export function hostSessions(id: string): Session[] {
  return Object.values(sessions()[id] ?? {})
    .filter((s) => s.status !== "waiting" && !s.ended)
    .sort((a, b) => b.updated - a.updated);
}

function NeedsYouCard(props: { r: HostRequest }) {
  const r = () => props.r;
  const s = () => sessions()[r().host]?.[r().session_id];
  const h = () => hosts().find((x) => x.id === r().host);
  const error = signal<string | null>(null);
  const act = (a: any) => answer(r().host, r().id, a).catch(() => error.set(t("err.answer")));
  const open = () => nav.push({ name: "chat", host: r().host, id: r().session_id });
  return (
    <View testID={`needs-${r().host}-${r().id}`} role="button" onPress={open} class="mx-4 gap-2 rounded-3xl bg-muted p-4 active:opacity-80">
      <View class="flex-row items-center gap-2">
        <AgentMark agent={s()?.agent ?? "claude"} />
        <Text class="line-clamp-1 flex-1 text-[17px] font-semibold text-foreground">{s()?.title || shortPath(s()?.cwd ?? "")}</Text>
      </View>
      <Text class="line-clamp-1 text-[13px] text-muted-foreground">
        {h() ? hostName(h()!) : ""} · <Text class="text-amber-600">{requestLine(r())}</Text>
      </Text>
      <If when={r().kind === "permission"}>
        <Text class="line-clamp-3 font-mono text-[13px] text-foreground">{describe(r())}</Text>
      </If>
      <If when={error()}>{(e) => <Text class="text-[13px] text-destructive">{e()}</Text>}</If>
      <View class="flex-row justify-end gap-2">
        <If when={r().kind === "permission"} else={<Button label={t("home.answer")} onPress={open} testID="answer" />}>
          <Button label={t("perm.deny")} onPress={() => void act({ deny: "Denied from the phone" })} testID="deny" />
          <Button label={t("perm.allow")} primary onPress={() => void act({ allow: true })} testID="allow" />
        </If>
      </View>
    </View>
  );
}

function SessionRow(props: { host: string; s: Session }) {
  const s = () => props.s;
  return (
    <View
      role="button"
      testID={`session-${s().session_id}`}
      accessibilityLabel={s().title}
      onPress={() => nav.push({ name: "chat", host: props.host, id: s().session_id })}
      class="flex-row items-center gap-3 px-5 py-3 active:bg-muted"
    >
      <AgentMark agent={s().agent} />
      <View class="flex-1">
        <Text class="line-clamp-1 text-[17px] text-foreground">{s().title || shortPath(s().cwd)}</Text>
        <Text class="line-clamp-1 text-[13px] text-muted-foreground">
          {s().agent === "codex" ? "Codex" : "Claude"} · {shortPath(s().cwd)}
        </Text>
      </View>
      <View class="items-end gap-1">
        <Text class="text-[12px] text-muted-foreground">{ago(s().updated * 1000)}</Text>
        <View accessibilityLabel={statusText(s().status)}>
          <StatusDot status={s().status} />
        </View>
      </View>
    </View>
  );
}

function HostGroup(props: { h: Host; single: boolean }) {
  const l = () => links()[props.h.id];
  const list = () => hostSessions(props.h.id);
  return (
    <If
      when={l()?.status !== "offline"}
      else={
        <View role="button" testID={`offline-${props.h.id}`} onPress={() => nav.push({ name: "host", id: props.h.id })} class="flex-row items-center gap-2 px-5 py-3 active:bg-muted">
          <StatusDot status="offline" />
          <Text class="line-clamp-1 flex-1 text-[15px] text-muted-foreground">
            {hostName(props.h)} · {linkText(props.h, l())}
          </Text>
        </View>
      }
    >
      <View class="gap-1 pt-3">
        <View class="flex-row items-center gap-2 px-5">
          <If when={!props.single}>
            <StatusDot status={l()?.status ?? "connecting"} />
            <Text class="text-[15px] font-semibold text-foreground">{hostName(props.h)}</Text>
            <Text class="line-clamp-1 flex-1 text-[15px] text-muted-foreground">· {linkText(props.h, l())}</Text>
          </If>
          <If when={props.single}>
            <Text class="text-[13px] text-muted-foreground">{t("home.sessions")}</Text>
          </If>
        </View>
        <Each of={list()} key={(s) => s.session_id}>
          {(s) => <SessionRow host={props.h.id} s={s()} />}
        </Each>
      </View>
    </If>
  );
}

export function Home() {
  const needs = () => allRequests();
  // One card per session: its oldest request.
  const cards = () => needs().filter((r, i, all) => all.findIndex((x) => x.host === r.host && x.session_id === r.session_id) === i);
  const allOffline = () => hosts().length > 0 && hosts().every((h) => links()[h.id]?.status === "offline");
  const anyOffline = () => hosts().some((h) => links()[h.id]?.status === "offline");
  const empty = () => cards().length === 0 && hosts().every((h) => hostSessions(h.id).length === 0);
  const hostsButton = (
    <View role="button" testID="hosts" accessibilityLabel={t("hosts.title")} onPress={() => nav.push({ name: "hosts" })} class="h-10 w-10 items-center justify-center rounded-full bg-muted active:opacity-60">
      <Icon src={macbook} />
      <If when={anyOffline()}>
        <View class="absolute right-1 top-1 h-2 w-2 rounded-full bg-amber-500" />
      </If>
    </View>
  );
  return (
    <View testID="home" class="flex-1 bg-background" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <View class="flex-row items-center justify-between px-5 pt-2">
        <Text class="text-[34px] font-bold text-foreground">{t("app.title")}</Text>
        {hostsButton}
      </View>
      <If when={allOffline()}>
        <View class="mx-4 mt-2 flex-row items-center gap-2 rounded-2xl bg-muted px-4 py-3">
          <Text class="flex-1 text-[15px] text-foreground">{t("home.all_offline")}</Text>
          <Button small label={t("home.retry_now")} onPress={retryAll} testID="retry-all" />
        </View>
      </If>
      <Scroll class="flex-1" contentClass={`gap-2 pb-8 ${allOffline() ? "opacity-50" : ""}`}>
        <If when={cards().length > 0}>
          <Text class="px-5 pt-3 text-[13px] text-muted-foreground">{t("home.needs_you", { count: needs().length })}</Text>
          <Each of={cards()} key={(r) => `${r.host}/${r.id}`}>
            {(r) => <NeedsYouCard r={r()} />}
          </Each>
        </If>
        <Each of={hosts()} key={(h) => h.id}>
          {(h) => <HostGroup h={h()} single={hosts().length === 1} />}
        </Each>
        <If when={empty() && !allOffline()}>
          <View testID="empty" class="items-center gap-2 px-8 pt-16">
            <Text class="text-[17px] font-semibold text-foreground">{t("home.empty_title")}</Text>
            <Text class="text-center text-[15px] text-muted-foreground">{t("home.empty_body")}</Text>
          </View>
        </If>
      </Scroll>
    </View>
  );
}
