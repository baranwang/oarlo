// The pairing panel. docs/design/desktop.md §5.7; Figma Desktop "Pairing Panel" (151:277):
// 360 wide, 22 / 24 / 16 padding, 14 radius; a 168 QR block (always ink on paper), the 6-digit
// code in JetBrains Mono 28/34, its expiry, the link and Copy, the routes the code carries.
import { cleanup, Clipboard, effect, pixelRatio, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { pairingOpen, refresh, state } from "./state";
import { Button, Icon, MONO, MONO_MEDIUM, routeTitle, Spinner } from "./ui";
import shield from "../assets/icons/shield-check-line.svg";
import timer from "../assets/icons/timer-line.svg";
import done from "../assets/icons/checkbox-circle-fill.svg";

/** The QR code: one view per run of dark cells, black on white in both modes (desktop/qr/*). */
export function Qr(props: { rows: string[] }) {
  // The QR block is 168 with 11.6 padding: the code fills ~145.
  const cell = () => 145 / Math.max(1, props.rows.length);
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
    <View testID="qr" class="h-[168px] w-[168px] items-center justify-center rounded-[8.7px] border-[0.7px] border-edge" style={{ backgroundColor: "#ffffff" }}>
      <View style={{ width: 145, height: 145 }}>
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
      class={`w-[360px] items-center rounded-[18px] bg-surface px-6 pb-4 pt-[22px] ${props.embedded ? "" : "border-hairline"}`}
    >
      <Text class="text-[15px] leading-5 font-semibold text-foreground">{t("pair.title")}</Text>
      <View class="h-1" />
      <Text class="text-center text-[12px] leading-4 text-text-secondary">{t("pair.intro")}</Text>
      <View class="h-4" />
      <If
        when={paired()}
        else={
          <If when={p()} else={<View class="h-[168px] items-center justify-center"><Spinner /></View>}>
            {(pp) => (
              <>
                <Qr rows={pp().qr} />
                <View class="h-3.5" />
                <Text class="text-[11px] leading-[14px] text-text-secondary">{t("pair.or_code")}</Text>
                <View class="h-0.5" />
                <Text testID="code" class="text-[28px] leading-[34px] text-foreground" style={{ ...MONO_MEDIUM, letterSpacing: 2 }}>
                  {code()}
                </Text>
                <View class="h-1" />
                <View class="flex-row items-center gap-1">
                  <Icon src={timer} class="h-3 w-3 tint-text-tertiary" />
                  <Text class="text-[11px] leading-[14px] text-text-tertiary">{t("pair.expires", { time: mmss(left()) })}</Text>
                </View>
                <View class="h-4" />
                <View class="flex-row items-center gap-1.5 self-stretch">
                  <View class="flex-1 overflow-hidden rounded-[6px] bg-fill-hover px-2 py-1">
                    <Text class="line-clamp-1 text-[11px] leading-[14px] text-text-secondary" style={MONO}>
                      {pp().link}
                    </Text>
                  </View>
                  <Button label={copied() ? t("common.copied") : t("common.copy")} onPress={() => void copy()} testID="copy-link" />
                </View>
                <View class="h-2.5" />
                <View class="gap-0.5 self-stretch">
                  <View class="flex-row items-center gap-[5px]">
                    <Icon src={shield} class="h-[13px] w-[13px] tint-text-secondary" />
                    <Text class="flex-1 text-[11px] leading-[14px] text-text-secondary">
                      {pp().included.length > 0
                        ? t("pair.routes", { n: pp().included.length, list: pp().included.map((r) => routeTitle(r)).join("、") })
                        : t("pair.no_routes")}
                    </Text>
                  </View>
                  <Each of={pp().left_out}>
                    {(r) => <Text class="pl-[18px] text-[11px] leading-[14px] text-text-tertiary">{t("pair.left_out", { route: routeTitle(r()) })}</Text>}
                  </Each>
                </View>
              </>
            )}
          </If>
        }
      >
        {(d) => (
          <View class="h-[250px] w-[312px] items-center justify-center gap-2.5">
            <Icon src={done} class="h-11 w-11 tint-success" />
            <Text testID="paired" class="text-[15px] leading-5 font-semibold text-foreground">{t("pair.paired", { name: d().name })}</Text>
          </View>
        )}
      </If>
      <View class="h-[18px]" />
      <View class="flex-row self-stretch justify-end">
        <Button label={t("common.done")} kind="prominent" onPress={props.onDone} testID="pair-done" />
      </View>
    </View>
  );
}
