import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { pair, parseAddress } from "./bridge";
import { Pill } from "./ui";

/** First run: connect to the bridge on the computer. */
export function Pair() {
  const draft = signal("");
  const error = signal<string | null>(null);
  const connect = () => {
    const addr = parseAddress(draft());
    if (!addr) {
      error.set("That doesn't look like an Oarlo address. Run `oarlo-bridge pair` on your computer and paste the ws:// line.");
      return;
    }
    error.set(null);
    void pair(addr);
  };
  return (
    <View
      class="flex-1 justify-center gap-4 bg-background px-6"
      style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(keyboard-inset-height)" }}
    >
      <Text class="text-3xl font-bold text-foreground">Oarlo</Text>
      <Text class="text-base text-muted-foreground">
        Talk to Claude Code and Codex on your computer. Run `oarlo-bridge pair` there, then scan its QR code with the Camera or paste the address below.
      </Text>
      <Input
        testID="address"
        value={draft()}
        onChange={({ value }) => draft.set(value)}
        onSubmit={connect}
        placeholder="ws://100.x.y.z:7600/?token=…"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="go"
        class="rounded-xl border border-border bg-card px-4 py-3 text-[15px] text-foreground"
      />
      <If when={error()}>{(e) => <Text class="text-sm text-destructive">{e()}</Text>}</If>
      <Pill label="Connect" primary onPress={connect} testID="connect" />
    </View>
  );
}
