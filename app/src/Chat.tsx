import { List, signal, Text, View } from "nsh";
import { TextView } from "nsh/base";
import { answer, chats, type Item, openChat, type Question, type Request, requests, send, sessions, stop } from "./bridge";
import {
  agentName,
  Button,
  Card,
  Code,
  ErrorText,
  Field,
  Icon,
  IconButton,
  type IconName,
  Notice,
  Option,
  Page,
  StatusDot,
} from "./ui";

/** What a permission request is about, in one line. */
export function describe(r: Request): string {
  const i = r.tool_input ?? {};
  return i.command ?? i.file_path ?? i.url ?? i.description ?? i.pattern ?? JSON.stringify(i);
}

/** The icon of a tool call, by its name (Claude's and Codex's). */
export function toolIcon(name = ""): IconName {
  const n = name.toLowerCase();
  if (/bash|shell|exec|command/.test(n)) return "terminal";
  if (/edit|write|patch|notebook/.test(n)) return "file-pen";
  if (/read|grep|glob|search|ls/.test(n)) return "search";
  if (/web|fetch|url/.test(n)) return "globe";
  return "wrench";
}

function Message(props: { item: Item }) {
  const i = () => props.item;
  const assistant = (
    <View selectable class="self-stretch">
      <TextView selectable markdown={i().text ?? ""} class="text-base text-foreground" />
    </View>
  );
  const tool = (
    <View class="flex-row items-start gap-2 self-stretch">
      <Icon name={toolIcon(i().name)} tone="muted" />
      <Text class="line-clamp-2 flex-1 text-xs text-muted-foreground">
        <Text class="font-mono text-foreground">{i().name}</Text>
        {` · ${i().summary ?? ""}`}
      </Text>
    </View>
  );
  return (
    <If when={i().role === "user"} else={<If when={i().role === "tool"} else={assistant}>{tool}</If>}>
      <View selectable class="max-w-[85%] self-end rounded-(--radius-card) bg-primary px-4 py-2 corner-squircle">
        <Text class="text-base text-primary-foreground">{i().text}</Text>
      </View>
    </If>
  );
}

type Act = (a: any) => void;

function Head(props: { title: string; position: string }) {
  return (
    <View class="flex-row items-start gap-3">
      <Text class="flex-1 text-base font-semibold text-foreground">{props.title}</Text>
      <If when={props.position}>
        <Text class="text-xs tabular-nums text-muted-foreground">{props.position}</Text>
      </If>
    </View>
  );
}

function Actions(props: { no: string; yes: string; onNo: () => void; onYes: () => void; yesDisabled?: boolean }) {
  return (
    <View class="flex-row gap-2">
      <Button label={props.no} onPress={props.onNo} class="flex-1" />
      <Button label={props.yes} variant="primary" disabled={props.yesDisabled} onPress={props.onYes} class="flex-1" />
    </View>
  );
}

function PermissionCard(props: { request: Request; position: string; act: Act }) {
  return (
    <>
      <Head title={`Allow ${props.request.tool_name}?`} position={props.position} />
      <Code text={describe(props.request)} />
      <Actions
        no="Deny"
        yes="Allow"
        onNo={() => props.act({ deny: "Denied from phone" })}
        onYes={() => props.act({ allow: true })}
      />
    </>
  );
}

function PlanCard(props: { request: Request; position: string; act: Act }) {
  return (
    <>
      <Head title="Approve this plan?" position={props.position} />
      <View class="max-h-72">
        <TextView selectable markdown={String(props.request.tool_input.plan ?? "")} class="text-sm text-foreground" />
      </View>
      <Actions
        no="Keep planning"
        yes="Approve"
        onNo={() => props.act({ deny: "Keep planning" })}
        onYes={() => props.act({ allow: true })}
      />
    </>
  );
}

/** One or more questions; each answer is an option's label or the user's own text. */
function QuestionCard(props: { request: Request; position: string; act: Act }) {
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
    <>
      <Each of={questions()}>
        {(q, i) => (
          <View class="gap-2">
            <Head title={q().question} position={i() === 0 ? props.position : ""} />
            <Each of={q().options ?? []}>
              {(o) => (
                <Option
                  label={o().label}
                  description={o().description || undefined}
                  selected={(picked()[q().question] ?? []).includes(o().label)}
                  onPress={() => pick(q(), o().label)}
                />
              )}
            </Each>
            <Field
              value={other()[q().question] ?? ""}
              onChange={({ value }) => other.update((o) => ({ ...o, [q().question]: value }))}
              placeholder="Other answer"
            />
          </View>
        )}
      </Each>
      <Actions
        no="Skip"
        yes="Answer"
        yesDisabled={!complete()}
        onNo={() => props.act({ deny: "The user skipped the question" })}
        onYes={submit}
      />
    </>
  );
}

export function Chat(props: { id: string }) {
  const session = () => sessions()[props.id];
  const agent = () => (session() ? agentName(session()!.agent) : "The agent");
  // Newest first: the list is inverted.
  const items = () => [...(chats()[props.id] ?? [])].reverse();
  // One request at a time, oldest first; the rest wait their turn.
  const open = () => Object.values(requests()).filter((r) => r.session_id === props.id).sort((a, b) => a.id - b.id);
  const first = () => open().slice(0, 1);
  const position = () => (open().length > 1 ? `1 of ${open().length}` : "");
  const draft = signal("");
  const error = signal<string | null>(null);
  const status = () => session()?.status ?? "idle";
  // An ended session keeps the title it had.
  let lastTitle = "";
  const title = () => (lastTitle = session()?.title || lastTitle) || "Session";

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

  const activity = (
    <If
      when={session()}
      else={<Notice title="This session has ended." />}
    >
      <If when={status() !== "idle"}>
        <Notice
          lead={
            <View class="w-6 items-center">
              <StatusDot status={status()} />
            </View>
          }
          title={status() === "waiting" ? `${agent()} needs you` : `${agent()} is working`}
          action={
            <If when={session()?.can_stop}>
              <Button label="Stop" icon="square" variant="danger" size="sm" onPress={() => run(stop(props.id))} testID="stop" />
            </If>
          }
        />
      </If>
    </If>
  );

  return (
    <Page title={title()}>
      <View class="flex-1" style={{ paddingBottom: "env(keyboard-inset-height)" }}>
        <List
          each={items()}
          inverted
          estimatedItemSize={48}
          style={{ flex: 1 }}
          contentClass="gap-3 px-4 py-4"
          keyboardDismissMode="interactive"
        >
          {(i) => <Message item={i()} />}
        </List>
        {activity}
        <View class="gap-3 border-t border-border px-4 pt-3" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          <Each of={first()} key={(r) => r.id}>
            {(r) => {
              const act = (a: any) => run(answer(r().id, a));
              return (
                <Card testID={`request-${r().id}`}>
                  <If
                    when={r().kind === "question"}
                    else={
                      <If when={r().kind === "plan"} else={<PermissionCard request={r()} position={position()} act={act} />}>
                        <PlanCard request={r()} position={position()} act={act} />
                      </If>
                    }
                  >
                    <QuestionCard request={r()} position={position()} act={act} />
                  </If>
                  <If when={open().length > 1}>
                    <Text class="text-xs text-muted-foreground">{open().length - 1} more waiting after this one</Text>
                  </If>
                </Card>
              );
            }}
          </Each>
          <If when={error()}>{(e) => <ErrorText text={e()} />}</If>
          <View class="flex-row items-end gap-2 pb-3">
            <Field
              testID="composer"
              value={draft()}
              onChange={({ value }) => draft.set(value)}
              onSubmit={submit}
              multiline
              submitBehavior="submit"
              returnKeyType="send"
              placeholder={session() ? `Message ${agent()}` : "Session ended"}
              readonly={!session()?.can_send}
              size="md"
              class="flex-1"
            />
            {/* centered on the field's one-line height */}
            <View class="h-10 justify-center">
              <IconButton
                icon="arrow-up"
                label="Send"
                disabled={!draft().trim() || !session()?.can_send}
                onPress={submit}
                testID="send"
              />
            </View>
          </View>
        </View>
      </View>
    </Page>
  );
}
