// The pairing panel. docs/design/desktop.md §5.7; Figma Desktop "Pairing Panel" (151:277):
// 360 wide, 22 / 24 / 16 padding, 14 radius; a 168 QR block (always ink on paper), the 6-digit
// code in JetBrains Mono 28/34, its expiry, the link and Copy, the routes the code carries.
import { cleanup, Clipboard, effect, pixelRatio, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { pairingOpen, refresh, state } from "./state";
import { Button, Icon, MONO, MONO_MEDIUM, routeTitle, Spinner, steps } from "./ui";
import shield from "../assets/icons/shield-check-line.svg";
import timer from "../assets/icons/timer-line.svg";
import done from "../assets/icons/checkbox-circle-fill.svg";

/** The QR code: one view per run of dark cells, black on white in both modes (desktop/qr/*). */
export function Qr(props: { rows: string[] }) {
  // The QR block is 42 steps with 3 of padding: the code fills 36.
  const cell = () => steps(36) / Math.max(1, props.rows.length);
  const runs = (row: string) => {
    const out: { start: number; len: number }[] = [];
    let i = 0;
    while (i < row.length) {
      if (row[i] === "1") {
        const s = i;
        while (row[i] === "1") i++;
        out.push({ start: s, len: i - s });
      } else i++;
    }
    return out;
  };
  return (
    <View testID="qr" class="h-42 w-42 items-center justify-center rounded-lg border border-edge bg-white">
      <View class="h-36 w-36">
        <Each of={props.rows}>
          {(row, y) => (
            <Each of={runs(row())}>
              {(r) => <View style={{ position: "absolute", top: y() * cell(), left: r().start * cell(), width: r().len * cell() + 0.2, height: cell() + 0.2, backgroundColor: "#000000" }} />}
            </Each>
          )}
        </Each>
      </View>
    </View>
  );
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s % 60)).padStart(2, "0")}`;

/** `embedded`: inside the first-run guide, without the panel's border and shadow. */
export function PairPanel(props: { onDone: () => void; embedded?: boolean }) {
  pairingOpen.set(true);
  void refresh();
  cleanup(() => pairingOpen.set(false));
  const p = () => state()?.pairing;
  const copied = signal(false);
  // A new device in the list while the panel is open is the one that just paired.
  const before = new Set((state()?.devices ?? []).map((d) => d.id));
  const paired = () => (state()?.devices ?? []).find((d) => !before.has(d.id));
  effect(() => {
    if (!paired()) return;
    const to = setTimeout(props.onDone, 2000);
    cleanup(() => clearTimeout(to));
  });
  // A smooth countdown between polls.
  const left = signal(0);
  effect(() => left.set(p()?.expires_in ?? 0));
  const tick = setInterval(() => left.set(Math.max(0, left() - 1)), 1000);
  cleanup(() => clearInterval(tick));
  const copy = async () => {
    await Clipboard.writeText(p()?.link ?? "");
    copied.set(true);
    setTimeout(() => copied.set(false), 1500);
  };
  const code = () => (p()?.code ?? "").replace(/^(\d{3})(\d{3})$/, "$1 $2");
  return (
    <View
      testID="pair-panel"
      style={props.embedded ? undefined : { borderWidth: 1 / pixelRatio() }}
      class={`w-90 items-center rounded-2xl bg-surface px-6 pb-4 pt-6 ${props.embedded ? "" : "border-hairline"}`}
    >
      <Text class="text-title font-semibold text-foreground">{t("pair.title")}</Text>
      <View class="h-1" />
      <Text class="text-center text-small text-text-secondary">{t("pair.intro")}</Text>
      <View class="h-4" />
      <If
        when={paired()}
        else={
          <If when={p()} else={<View class="h-42 items-center justify-center"><Spinner /></View>}>
            {(pp) => (
              <>
                <Qr rows={pp().qr} />
                <View class="h-4" />
                <Text class="text-caption text-text-secondary">{t("pair.or_code")}</Text>
                <View class="h-1" />
                <Text testID="code" class="text-code tracking-widest text-foreground" style={MONO_MEDIUM}>
                  {code()}
                </Text>
                <View class="h-1" />
                <View class="flex-row items-center gap-1">
                  <Icon src={timer} class="h-3 w-3 tint-text-tertiary" />
                  <Text class="text-caption text-text-tertiary">{t("pair.expires", { time: mmss(left()) })}</Text>
                </View>
                <View class="h-4" />
                <View class="flex-row items-center gap-2 self-stretch">
                  <View class="flex-1 overflow-hidden rounded-lg bg-fill-hover px-2 py-1">
                    <Text class="line-clamp-1 text-caption text-text-secondary" style={MONO}>
                      {pp().link}
                    </Text>
                  </View>
                  <Button label={copied() ? t("common.copied") : t("common.copy")} onPress={() => void copy()} testID="copy-link" />
                </View>
                <View class="h-3" />
                <View class="self-stretch">
                  <View class="flex-row items-center gap-1">
                    <Icon src={shield} class="h-3 w-3 tint-text-secondary" />
                    <Text class="flex-1 text-caption text-text-secondary">
                      {pp().included.length > 0
                        ? t("pair.routes", { n: pp().included.length, list: pp().included.map((r) => routeTitle(r)).join("、") })
                        : t("pair.no_routes")}
                    </Text>
                  </View>
                  <Each of={pp().left_out}>
                    {(r) => <Text class="pl-5 text-caption text-text-tertiary">{t("pair.left_out", { route: routeTitle(r()) })}</Text>}
                  </Each>
                </View>
              </>
            )}
          </If>
        }
      >
        {(d) => (
          <View class="h-62 w-78 items-center justify-center gap-2">
            <Icon src={done} class="h-11 w-11 tint-success" />
            <Text testID="paired" class="text-title font-semibold text-foreground">{t("pair.paired", { name: d().name })}</Text>
          </View>
        )}
      </If>
      <View class="h-5" />
      <View class="flex-row self-stretch justify-end">
        <Button label={t("common.done")} kind="prominent" onPress={props.onDone} testID="pair-done" />
      </View>
    </View>
  );
}
