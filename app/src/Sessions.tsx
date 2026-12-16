import { List, Text, View } from "nsh";
import { AlertDialog } from "nsh/base";
import { address, connection, type Session, sessions, unpair } from "./bridge";
import { agentName, Button, CountBadge, Empty, Icon, ListRow, nav, Notice, Page, StatusDot, statusText, statusTone } from "./ui";

const rank = { waiting: 0, working: 1, idle: 2 } as const;

/** Sessions that need the user first, then running ones, then the most recent. */
export function sorted(all: Record<string, Session>): Session[] {
  return Object.values(all).sort((a, b) => rank[a.status] - rank[b.status] || b.updated - a.updated);
}

const shortPath = (p: string) => p.replace(/^\/(Users|home)\/[^/]+/, "~");

/** `now`, `5m`, `2h`, `3d` from a time in seconds. */
export function ago(secs: number, now = Date.now() / 1000): string {
  const d = Math.max(0, now - secs);
  return d < 60 ? "now" : d < 3600 ? `${Math.floor(d / 60)}m` : d < 86400 ? `${Math.floor(d / 3600)}h` : `${Math.floor(d / 86400)}d`;
}

/** The host of the paired address, without its token. */
const host = (addr: string | null) => addr?.match(/^wss?:\/\/([^/?#]+)/)?.[1] ?? "";

async function confirmUnpair() {
  const { action } = await AlertDialog.show({
    title: "Unpair from this computer?",
    description: "To pair again, run oarlo pair on your computer.",
    actions: [
      { label: "Cancel", role: "cancel", id: "cancel" },
      { label: "Unpair", role: "destructive", id: "unpair" },
    ],
  });
  if (action === "unpair") await unpair();
}

function Connection() {
  const state = connection;
  return (
    <Notice
      tone={state() === "offline" ? "attention" : "neutral"}
      lead={
        <View class="size-8 items-center justify-center rounded-full bg-background">
          <Icon name={state() === "offline" ? "wifi-off" : "laptop"} tone={state() === "offline" ? "attention" : "foreground"} />
        </View>
      }
      title={
        state() === "online" ? "Your computer" : state() === "connecting" ? "Connecting to your computer…" : "Can't reach your computer. Retrying…"
      }
      detail={
        state() === "online"
          ? `Connected · ${host(address())}`
          : state() === "connecting"
            ? host(address())
            : "Check that the bridge is running and Tailscale is on."
      }
      action={<Button label="Unpair…" variant="danger" size="sm" onPress={() => void confirmUnpair()} testID="unpair" />}
    />
  );
}

function Row(props: { session: Session }) {
  const s = () => props.session;
  return (
    <ListRow
      testID={`session-${s().session_id}`}
      label={`${s().title || shortPath(s().cwd)}, ${statusText(s().status)}, ${agentName(s().agent)}`}
      onPress={() => nav.push({ name: "chat", id: s().session_id })}
    >
      <View class="w-6 items-center">
        <StatusDot status={s().status} />
      </View>
      <View class="flex-1 gap-0.5">
        <Text class="line-clamp-1 text-base font-semibold text-foreground">{s().title || shortPath(s().cwd)}</Text>
        <Text class="line-clamp-1 text-sm text-muted-foreground">
          <Text class={statusTone(s().status)}>{statusText(s().status)}</Text>
          {` · ${agentName(s().agent)} · ${shortPath(s().cwd)}`}
        </Text>
      </View>
      <View class="items-end gap-1">
        <Text class="text-xs tabular-nums text-muted-foreground">{ago(s().updated)}</Text>
        <CountBadge count={s().pending} />
      </View>
    </ListRow>
  );
}

export function Sessions() {
  return (
    <Page title="Sessions">
      <Connection />
      <List
        each={sorted(sessions())}
        keyExtractor={(s) => s.session_id}
        estimatedItemSize={64}
        // What the list shows while offline may be out of date.
        style={{ flex: 1, opacity: connection() === "online" ? 1 : 0.6 }}
        empty={
          <If when={connection() === "online"}>
            <Empty
              icon="message-square"
              title="No sessions yet"
              body="Open Claude Code or Codex on your computer. With the Oarlo plugin and the bridge running, they show up here."
            />
          </If>
        }
      >
        {(s) => <Row session={s()} />}
      </List>
    </Page>
  );
}
