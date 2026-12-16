import { signal, Text, View } from "nsh";
import { pair, parseAddress } from "./bridge";
import { Button, ErrorText, Field } from "./ui";

function Step(props: { n: number; children: any }) {
  return (
    <View class="flex-row items-center gap-3">
      <View class="size-6 items-center justify-center rounded-full bg-muted">
        <Text class="text-xs font-semibold tabular-nums text-muted-foreground">{String(props.n)}</Text>
      </View>
      <Text class="flex-1 text-sm text-foreground">{props.children}</Text>
    </View>
  );
}

/** First run: connect to the bridge on the computer. */
export function Pair() {
  const draft = signal("");
  const error = signal<string | null>(null);
  const connect = () => {
    const addr = parseAddress(draft());
    if (!addr) {
      error.set("That doesn't look like an Oarlo address. Run `oarlo pair` on your computer and paste the ws:// line.");
      return;
    }
    error.set(null);
    void pair(addr);
  };
  return (
    <View
      class="flex-1 justify-center gap-8 bg-background px-6"
      style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(keyboard-inset-height)" }}
    >
      <View class="gap-2">
        <Text class="text-3xl font-bold text-foreground">Oarlo</Text>
        <Text class="text-base text-muted-foreground">Talk to Claude Code and Codex on your computer.</Text>
      </View>
      <View class="gap-3">
        <Step n={1}>
          Run <Text class="font-mono">oarlo pair</Text> on your computer
        </Step>
        <Step n={2}>Scan its QR code with the Camera</Step>
        <Step n={3}>Or paste the address it prints</Step>
      </View>
      <View class="gap-3">
        <Field
          testID="address"
          value={draft()}
          onChange={({ value }) => {
            draft.set(value);
            error.set(null);
          }}
          onSubmit={connect}
          placeholder="ws://100.x.y.z:7600/?token=…"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="go"
          invalid={!!error()}
          class="font-mono"
        />
        <If when={error()}>{(e) => <ErrorText text={e()} />}</If>
        <Button label="Connect" variant="primary" onPress={connect} testID="connect" />
      </View>
      <Text class="text-xs text-muted-foreground">
        Your phone reaches the computer over Tailscale: install it on both and sign in to the same account.
      </Text>
    </View>
  );
}
