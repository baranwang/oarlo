import { List, signal, Text, View } from "nsh";
import { Input, TextView } from "nsh/base";
import { answer, chats, type Item, openChat, type Question, type Request, requests, send, sessions, stop } from "./bridge";
import { agentName, Page, Pill } from "./ui";

/** What a permission request is about, in one line. */
export function describe(r: Request): string {
  const i = r.tool_input ?? {};
  return i.command ?? i.file_path ?? i.url ?? i.description ?? i.pattern ?? JSON.stringify(i);
}

function Bubble(props: { item: Item }) {
  const i = () => props.item;
  const assistant = (
    <View class="max-w-[95%] self-start">
      <TextView selectable markdown={i().text ?? ""} class="text-[15px] text-foreground" />
    </View>
  );
  const tool = (
    <Text class="line-clamp-2 self-start font-mono text-xs text-muted-foreground">
      {i().name} · {i().summary}
    </Text>
  );
  return (
    <If when={i().role === "user"} else={<If when={i().role === "tool"} else={assistant}>{tool}</If>}>
      <View selectable class="max-w-[85%] self-end rounded-2xl bg-primary px-3 py-2">
        <Text class="text-[15px] text-primary-foreground">
          {i().text}
        </Text>
      </View>
    </If>
  );
}

function Card(props: { request: Request; children: any }) {
  return (
    <View testID={`request-${props.request.id}`} class="gap-2 rounded-2xl border border-amber-500 bg-card p-3">
      {props.children}
    </View>
  );
}

function PermissionCard(props: { request: Request; act: (a: any) => void }) {
  return (
    <Card request={props.request}>
      <Text class="text-sm font-semibold text-foreground">Allow {props.request.tool_name}?</Text>
      <Text class="line-clamp-6 font-mono text-xs text-foreground">
        {describe(props.request)}
      </Text>
      <View class="flex-row justify-end gap-2">
        <Pill label="Deny" danger onPress={() => props.act({ deny: "Denied from phone" })} />
        <Pill label="Allow" primary onPress={() => props.act({ allow: true })} />
      </View>
    </Card>
  );
}

function PlanCard(props: { request: Request; act: (a: any) => void }) {
  return (
    <Card request={props.request}>
      <Text class="text-sm font-semibold text-foreground">Approve this plan?</Text>
      <View class="max-h-72">
        <TextView selectable markdown={String(props.request.tool_input.plan ?? "")} class="text-sm text-foreground" />
      </View>
      <View class="flex-row justify-end gap-2">
        <Pill label="Keep planning" onPress={() => props.act({ deny: "Keep planning" })} />
        <Pill label="Approve" primary onPress={() => props.act({ allow: true })} />
      </View>
    </Card>
  );
}

/** One or more questions; each answer is an option's label or the user's own text. */
function QuestionCard(props: { request: Request; act: (a: any) => void }) {
  const questions = (): Question[] => props.request.tool_input.questions ?? [];
  const picked = signal<Record<string, string[]>>({});
  const other = signal<Record<string, string>>({});
  const chosen = (q: Question) => (other()[q.question]?.trim() ? [other()[q.question].trim()] : (picked()[q.question] ?? []));
  const complete = () => questions().every((q) => chosen(q).length > 0);
  const submit = () => props.act({ answers: Object.fromEntries(questions().map((q) => [q.question, chosen(q).join(", ")])) });
  const pick = (q: Question, label: string) => {
    const now = picked()[q.question] ?? [];
    const next = q.multiSelect ? (now.includes(label) ? now.filter((l) => l !== label) : [...now, label]) : [label];
    picked.update((p) => ({ ...p, [q.question]: next }));
    other.update((o) => ({ ...o, [q.question]: "" }));
    // A single single-choice question is answered by its tap.
    if (questions().length === 1 && !q.multiSelect) submit();
  };
  return (
    <Card request={props.request}>
      <Each of={questions()}>
        {(q) => (
          <View class="gap-2">
            <Text class="text-sm font-semibold text-foreground">{q().question}</Text>
            <View class="flex-row flex-wrap gap-2">
              <Each of={q().options ?? []}>
                {(o) => (
                  <Pill
                    label={o().label}
                    primary={(picked()[q().question] ?? []).includes(o().label)}
                    onPress={() => pick(q(), o().label)}
                  />
                )}
              </Each>
            </View>
            <Input
              value={other()[q().question] ?? ""}
              onChange={({ value }) => other.update((o) => ({ ...o, [q().question]: value }))}
              placeholder="Other answer"
              class="rounded-lg border border-border px-3 py-2 text-sm text-foreground"
            />
          </View>
        )}
      </Each>
      <View class="flex-row justify-end gap-2">
        <Pill label="Skip" onPress={() => props.act({ deny: "The user skipped the question" })} />
        <Pill label="Answer" primary disabled={!complete()} onPress={submit} />
      </View>
    </Card>
  );
}

export function Chat(props: { id: string }) {
  const session = () => sessions()[props.id];
  // Newest first: the list is inverted.
  const items = () => [...(chats()[props.id] ?? [])].reverse();
  // One request at a time, oldest first; the rest wait their turn.
  const open = () => Object.values(requests()).filter((r) => r.session_id === props.id).sort((a, b) => a.id - b.id);
  const first = () => open().slice(0, 1);
  const draft = signal("");
  const error = signal<string | null>(null);
  const busy = () => session()?.status === "working" || session()?.status === "waiting";

  const run = (p: Promise<unknown>) =>
    p.then(
      () => error.set(null),
      (e) => error.set(String(e?.message ?? e)),
    );
  run(openChat(props.id));
  const submit = () => {
    const text = draft().trim();
    if (!text) return;
    draft.set("");
    run(send(props.id, text));
  };

  return (
    <Page
      title={session()?.title || "Session"}
      right={
        <If when={busy() && session()?.can_stop}>
          <Text role="button" testID="stop" onPress={() => run(stop(props.id))} class="font-semibold text-destructive active:opacity-60">
            Stop
          </Text>
        </If>
      }
    >
      <View class="flex-1" style={{ paddingBottom: "env(keyboard-inset-height)" }}>
        <If when={!session()}>
          <View class="bg-muted px-4 py-2">
            <Text class="text-sm text-muted-foreground">This session has ended.</Text>
          </View>
        </If>
        <List
          each={items()}
          inverted
          estimatedItemSize={48}
          style={{ flex: 1 }}
          contentClass="gap-2 p-3"
          keyboardDismissMode="interactive"
        >
          {(i) => <Bubble item={i()} />}
        </List>
        <View class="gap-2 border-t border-border px-3 py-2" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          <If when={open().length > 1}>
            <Text class="text-xs text-muted-foreground">{open().length - 1} more waiting after this one</Text>
          </If>
          <Each of={first()} key={(r) => r.id}>
            {(r) => {
              const act = (a: any) => run(answer(r().id, a));
              return (
                <If
                  when={r().kind === "question"}
                  else={
                    <If when={r().kind === "plan"} else={<PermissionCard request={r()} act={act} />}>
                      <PlanCard request={r()} act={act} />
                    </If>
                  }
                >
                  <QuestionCard request={r()} act={act} />
                </If>
              );
            }}
          </Each>
          <If when={error()}>{(e) => <Text class="text-sm text-destructive">{e()}</Text>}</If>
          <View class="flex-row items-end gap-2">
            <Input
              testID="composer"
              value={draft()}
              onChange={({ value }) => draft.set(value)}
              onSubmit={submit}
              multiline
              submitBehavior="submit"
              returnKeyType="send"
              placeholder={session() ? `Message ${agentName(session()!.agent)}` : "Session ended"}
              readonly={!session()?.can_send}
              class="max-h-32 flex-1 rounded-2xl border border-border bg-card px-3 py-2 text-[15px] text-foreground"
            />
            <Pill label="Send" primary disabled={!draft().trim() || !session()?.can_send} onPress={submit} testID="send" />
          </View>
        </View>
      </View>
    </Page>
  );
}
