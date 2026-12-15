import { List, Text, View } from "nsh";
import { connection, type Session, sessions, unpair } from "./bridge";
import { agentName, nav, Page, StatusDot, statusText } from "./ui";

const rank = { waiting: 0, working: 1, idle: 2 } as const;

/** Sessions that need the user first, then running ones, then the most recent. */
export function sorted(all: Record<string, Session>): Session[] {
  return Object.values(all).sort((a, b) => rank[a.status] - rank[b.status] || b.updated - a.updated);
}

const shortPath = (p: string) => p.replace(/^\/(Users|home)\/[^/]+/, "~");

export function Sessions() {
  const banner = () =>
    connection() === "online" ? null : connection() === "connecting" ? "Connecting to your computer…" : "Can't reach your computer. Retrying…";
  return (
    <Page
      title="Sessions"
      right={
        <Text role="button" testID="unpair" onPress={() => void unpair()} class="text-primary active:opacity-60">
          Unpair
        </Text>
      }
    >
      <If when={banner()}>
        {(b) => (
          <View class="bg-muted px-4 py-2">
            <Text class="text-sm text-muted-foreground">{b()}</Text>
          </View>
        )}
      </If>
      <List
        each={sorted(sessions())}
        keyExtractor={(s) => s.session_id}
        estimatedItemSize={72}
        style={{ flex: 1 }}
        empty={
          <View class="items-center p-8">
            <Text class="text-center text-muted-foreground">
              No sessions yet. Open Claude Code or Codex on your computer; with the Oarlo plugin and the bridge running, they show up here.
            </Text>
          </View>
        }
      >
        {(s) => (
          <View
            role="button"
            testID={`session-${s().session_id}`}
            onPress={() => nav.push({ name: "chat", id: s().session_id })}
            class="gap-1 border-b border-border px-4 py-3 active:bg-muted"
          >
            <View class="flex-row items-center gap-2">
              <StatusDot status={s().status} />
              <Text class="line-clamp-1 flex-1 text-base font-medium text-foreground">
                {s().title || shortPath(s().cwd)}
              </Text>
              <Text class="text-xs text-muted-foreground">{agentName(s().agent)}</Text>
            </View>
            <Text class="line-clamp-1 text-sm text-muted-foreground">
              {statusText(s().status)}
              {s().pending > 0 ? ` · ${s().pending} waiting` : ""} · {shortPath(s().cwd)}
            </Text>
          </View>
        )}
      </List>
    </Page>
  );
}
