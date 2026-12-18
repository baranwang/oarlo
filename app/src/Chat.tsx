// A session: its transcript, the requests floating over the composer, and the
// composer. docs/design/mobile.md §4.3.
import { List, signal, Text, View } from "nsh";
import { Input, TextView } from "nsh/base";
import { t } from "nsh/i18n";
import { answer, answeredOnHost, chatKey, chats, hostById, hostName, type Item, links, openChat, type Question, type Request, requests, send, sessions, stop } from "./hosts";
import arrowUp from "../assets/icons/arrow-up-line.svg";
import stopIcon from "../assets/icons/stop-fill.svg";
import closeIcon from "../assets/icons/close-line.svg";
import { agentName, Button, describe, Icon, Kubai, Page, permissionTitle, requestIcon, shortPath, toolIcon, steps, IOS, wide } from "./ui";
import { Split } from "./Home";

function Bubble(props: { item: Item; fromHostLabel: boolean }) {
  const i = () => props.item;
  const assistant = (
    <View class="max-w-11/12 self-start">
      <TextView selectable markdown={i().text ?? ""} class="text-callout text-foreground" />
    </View>
  );
  const tool = (
    <View class="flex-row items-center gap-2 self-start">
      <Icon src={toolIcon(i().name)} class="h-4 w-4 tint-muted-foreground" />
      <Text class="line-clamp-1 text-label text-muted-foreground">
        <Text class="font-semibold text-foreground">{i().name}</Text> <Text class="font-mono">{i().summary}</Text>
      </Text>
    </View>
  );
  return (
    <If when={i().role === "user"} else={<If when={i().role === "tool"} else={assistant}>{tool}</If>}>
      <View class="max-w-5/6 items-end gap-1 self-end">
        <If when={props.fromHostLabel}>
          <Text class="text-caption text-muted-foreground">{t("chat.from_host")}</Text>
        </If>
        <View selectable class="rounded-3xl bg-secondary px-4 py-3">
          <Text class="text-callout text-foreground">{i().text}</Text>
        </View>
      </View>
    </If>
  );
}

/** The header of a request card: its kind, place in the queue, and the hide button. */
function CardHead(props: { r: Request; total: number; onHide: () => void }) {
  return (
    <View class="flex-row items-center gap-2">
      <Kubai name={requestIcon(props.r.kind)} size={steps(5)} />
      <Text class="text-footnote font-semibold text-muted-foreground">{t(`kind.${props.r.kind}`)}</Text>
      <If when={props.total > 1}>
        <Text testID="queue" class="text-footnote text-muted-foreground">· {t("req.queue", { n: 1, total: props.total })}</Text>
      </If>
      <View class="flex-1" />
      <View role="button" accessibilityLabel={t("req.collapse")} testID="hide-request" onPress={props.onHide} class="h-7 w-7 items-center justify-center active:opacity-60">
        <Icon src={closeIcon} class="h-5 w-5 tint-muted-foreground" />
      </View>
    </View>
  );
}

function PermissionBody(props: { r: Request; cwd: string; act: (a: any) => void }) {
  return (
    <View class="gap-2">
      <Text class="text-body font-semibold text-foreground">{permissionTitle(props.r)}</Text>
      <Text class="line-clamp-8 rounded-2xl bg-secondary p-3 font-mono text-footnote text-foreground">{describe(props.r)}</Text>
      <Text class="text-caption text-muted-foreground">{t("perm.detail", { tool: props.r.tool_name, cwd: shortPath(props.cwd) })}</Text>
      <View class="flex-row justify-end gap-2 pt-1">
        <Button small label={t("perm.deny")} onPress={() => props.act({ deny: "Denied from the phone" })} />
        <Button small label={t("perm.allow")} primary onPress={() => props.act({ allow: true })} />
      </View>
    </View>
  );
}

function PlanBody(props: { r: Request; act: (a: any) => void }) {
  return (
    <View class="gap-2">
      <Text class="text-body font-semibold text-foreground">{t("plan.title")}</Text>
      <View class="max-h-72">
        <TextView selectable markdown={String(props.r.tool_input.plan ?? "")} class="text-subheadline text-foreground" />
      </View>
      <View class="flex-row justify-end gap-2">
        <Button small label={t("plan.keep")} onPress={() => props.act({ deny: "Keep planning" })} />
        <Button small label={t("plan.approve")} primary onPress={() => props.act({ allow: true })} />
      </View>
    </View>
  );
}

/** One question at a time; each answer is an option's label or the user's own text. */
function QuestionBody(props: { r: Request; act: (a: any) => void }) {
  const questions = (): Question[] => props.r.tool_input.questions ?? [];
  const at = signal(0);
  const picked = signal<Record<string, string[]>>({});
  const other = signal<Record<string, string>>({});
  const q = () => questions()[at()];
  const chosen = (x: Question) => (other()[x.question]?.trim() ? [other()[x.question].trim()] : (picked()[x.question] ?? []));
  const isPicked = (label: string) => (picked()[q()?.question] ?? []).includes(label);
  const last = () => at() >= questions().length - 1;
  const submit = () => props.act({ answers: Object.fromEntries(questions().map((x) => [x.question, chosen(x).join(", ")])) });
  const forward = () => (last() ? submit() : at.set(at() + 1));
  const pick = (label: string) => {
    const x = q();
    const now = picked()[x.question] ?? [];
    picked.update((p) => ({ ...p, [x.question]: x.multiSelect ? (now.includes(label) ? now.filter((l) => l !== label) : [...now, label]) : [label] }));
    other.update((o) => ({ ...o, [x.question]: "" }));
  };
  return (
    <View class="gap-2">
      <If when={questions().length > 1}>
        <Text class="text-footnote text-muted-foreground">{t("q.progress", { n: at() + 1, total: questions().length })}</Text>
      </If>
      <Text class="text-body font-semibold text-foreground">{q()?.question ?? ""}</Text>
      <If when={q()?.multiSelect}>
        <Text class="text-footnote text-muted-foreground">{t("q.choose_any")}</Text>
      </If>
      <Each of={q()?.options ?? []}>
        {(o) => (
          <View
            role="button"
            accessibilityLabel={o().label}
            accessibilityState={{ selected: isPicked(o().label) }}
            onPress={() => pick(o().label)}
            class={` rounded-2xl border px-4 py-3 active:opacity-70 ${isPicked(o().label) ? "border-primary bg-primary-subtle" : "border-border"}`}
          >
            <Text class="text-callout text-foreground">{o().label}</Text>
            <If when={o().description}>
              <Text class="text-footnote text-muted-foreground">{o().description}</Text>
            </If>
          </View>
        )}
      </Each>
      <Input
        value={other()[q()?.question] ?? ""}
        onChange={({ value }) => other.update((o) => ({ ...o, [q().question]: value }))}
        placeholder={t("q.other")}
        class="rounded-2xl bg-secondary px-4 py-3 text-callout text-foreground"
      />
      <View class="flex-row justify-end gap-2">
        <Button small label={t("q.skip")} onPress={() => props.act({ deny: "The user skipped the question" })} />
        <Button small label={last() ? t("q.send") : t("q.next")} primary disabled={!q() || chosen(q()).length === 0} onPress={forward} testID="send-answer" />
      </View>
    </View>
  );
}

export function Chat(props: { host: string; id: string }) {
  const key = chatKey(props.host, props.id);
  const session = () => sessions()[props.host]?.[props.id];
  const host = () => hostById(props.host);
  const online = () => links()[props.host]?.status === "online";
  const items = () => [...(chats()[key] ?? [])].reverse(); // newest first: the list is inverted
  const open = () => Object.values(requests()[props.host] ?? {}).filter((r) => r.session_id === props.id).sort((a, b) => a.id - b.id);
  const first = () => open().slice(0, 1);
  const hidden = signal<number | null>(null);
  const draft = signal("");
  const error = signal<string | null>(null);
  const ended = () => !session() || !!session()?.ended;
  const working = () => session()?.status === "working" && !ended();
  const canSend = () => online() && !ended() && !!session()?.can_send;

  const run = (p: Promise<unknown>, failure: string) => p.then(() => error.set(null), () => error.set(failure));
  void openChat(props.host, props.id).catch(() => {});
  const submit = () => {
    const text = draft().trim();
    if (!text || !canSend()) return;
    draft.set("");
    void run(send(props.host, props.id, text), t("err.send"));
  };
  const action = () => (working() && !draft().trim() ? "stop" : "send");
  const press = () => {
    if (action() === "send") submit();
    else if (session()?.can_stop) void run(stop(props.host, props.id), t("err.stop"));
  };
  const placeholder = () => (ended() ? t("chat.ended") : !online() ? t("chat.offline") : t("chat.placeholder", { agent: agentName(session()!.agent) }));
  const subtitle = () => `${host() ? hostName(host()!) : ""} · ${shortPath(session()?.cwd ?? "")}`;
  const endedAt = () => new Date(session()?.ended ?? Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const lit = () => action() === "stop" || (canSend() && !!draft().trim());
  const focused = signal(false);

  const chatBody = () => (
    <>
      <View class="flex-1" style={{ paddingBottom: "env(keyboard-inset-height)" }}>
        <If when={!chats()[key]}>
          <View testID="loading" class="gap-3 px-5 py-4">
            <View class="h-4 w-3/5 self-end rounded-full bg-secondary" />
            <View class="h-4 w-11/12 rounded-full bg-secondary" />
            <View class="h-4 w-4/5 rounded-full bg-secondary" />
            <View class="h-4 w-2/3 rounded-full bg-secondary" />
          </View>
        </If>
        <List each={items()} inverted estimatedItemSize={steps(12)} style={{ flex: 1 }} contentClass="gap-3 px-5 py-3" keyboardDismissMode="interactive">
          {(i) => <Bubble item={i()} fromHostLabel={i().role === "user" && !i().origin && session()?.agent === "claude"} />}
        </List>
        <View class="gap-2 px-4 pb-2" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          <If when={working()}>
            <Text testID="working" class="px-1 text-subheadline text-muted-foreground">{t("chat.working")}</Text>
          </If>
          <If when={session()?.ended}>
            <Text class="self-center text-footnote text-muted-foreground">{t("chat.ended_at", { time: endedAt() })}</Text>
          </If>
          <If when={answeredOnHost()[key] && open().length === 0}>
            <Text testID="answered-on-host" class="self-center rounded-full bg-secondary px-3 py-1 text-footnote text-muted-foreground">{t("chat.answered_on_host")}</Text>
          </If>
          <Each of={first()} key={(r) => r.id}>
            {(r) => {
              const act = (a: any) => void run(answer(props.host, r().id, a), t("err.answer"));
              const body = (
                <If when={r().kind === "question"} else={<If when={r().kind === "plan"} else={<PermissionBody r={r()} cwd={session()?.cwd ?? ""} act={act} />}><PlanBody r={r()} act={act} /></If>}>
                  <QuestionBody r={r()} act={act} />
                </If>
              );
              return (
                <If
                  when={hidden() !== r().id}
                  else={
                    <View role="button" testID="request-chip" onPress={() => hidden.set(null)} class="flex-row items-center gap-2 self-start rounded-full bg-attention-surface px-3 py-2 active:opacity-60">
                      <Kubai name={requestIcon(r().kind)} size={steps(4)} />
                      <Text class="text-footnote font-semibold text-attention-text">{t(`req.chip.${r().kind}`)}</Text>
                    </View>
                  }
                >
                  <View testID={`request-${r().id}`} class={`gap-3 rounded-4xl p-4 ${IOS ? "" : "border border-border bg-background shadow-lg"}`} style={IOS ? { glassEffect: "regular" } : undefined}>
                    <CardHead r={r()} total={open().length} onHide={() => hidden.set(r().id)} />
                    {body}
                  </View>
                </If>
              );
            }}
          </Each>
          <If when={error()}>{(e) => <Text class="text-footnote text-destructive">{e()}</Text>}</If>
          {/* iOS: the system's glass; Android and the web: Material 3's filled container. At rest one row,
              the field and the button 10 steps tall with 2 around both; focused, it opens to a taller
              field with the button on a row under it, as Codex's composer does. */}
          <View
            class={`gap-2 rounded-3xl p-2 pl-4 ${focused() ? "" : "flex-row items-center"} ${IOS ? "" : "bg-secondary"}`}
            style={IOS ? { glassEffect: "regular" } : undefined}
          >
            <Input
              testID="composer"
              value={draft()}
              onChange={({ value }) => draft.set(value)}
              onSubmit={submit}
              onFocus={() => focused.set(true)}
              onBlur={() => focused.set(false)}
              multiline
              submitBehavior="submit"
              returnKeyType="send"
              placeholder={placeholder()}
              readonly={!canSend()}
              class={`py-2 text-body text-foreground ${focused() ? "min-h-24 max-h-48" : "min-h-10 max-h-32 flex-1"}`}
            />
            <View
              role="button"
              testID={action()}
              accessibilityLabel={action() === "stop" ? t("chat.stop") : t("chat.send")}
              onPress={press}
              class={`h-10 w-10 items-center justify-center self-end rounded-full active:opacity-60 ${action() === "stop" ? "bg-primary" : lit() ? "bg-brand" : "bg-foreground/10"}`}
            >
              <Icon src={action() === "stop" ? stopIcon : arrowUp} class={`h-5 w-5 ${action() === "stop" ? "tint-primary-foreground" : lit() ? "tint-brand-foreground" : "tint-muted-foreground"}`} />
            </View>
          </View>
        </View>
      </View>
    </>
  );

  return (
    <Page title={session()?.title || shortPath(session()?.cwd ?? "")} subtitle={subtitle()} full testID="chat">
      <If when={wide()} else={chatBody()}>
        <Split>{chatBody()}</Split>
      </If>
    </Page>
  );
}
