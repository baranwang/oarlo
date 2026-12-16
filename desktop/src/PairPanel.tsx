// The pairing panel: QR code, the 6-digit code with its countdown, the link, the routes it
// carries. docs/design/desktop.md §5.7; Figma Desktop "设备 · 配对面板".
import { cleanup, Clipboard, effect, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { pairingOpen, refresh, state } from "./state";
import { Button, Icon, routeTitle, Spinner } from "./ui";
import shield from "../assets/icons/shield-check-line.svg";
import clock from "../assets/icons/time-line.svg";

/** The QR code, one view per run of dark cells in each row: always black on white. */
export function Qr(props: { rows: string[]; size?: number }) {
  const cell = () => Math.max(2, Math.floor((props.size ?? 132) / Math.max(1, props.rows.length)));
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
  const size = () => props.rows.length * cell();
  return (
    <View testID="qr" class="items-center justify-center rounded-[10px] border border-hairline p-3" style={{ backgroundColor: "#ffffff" }}>
      <View style={{ width: size(), height: size() }}>
        <Each of={props.rows}>
          {(row, y) => (
            <Each of={runs(row())}>
              {(r) => <View style={{ position: "absolute", top: y() * cell(), left: r().start * cell(), width: r().len * cell(), height: cell(), backgroundColor: "#000000" }} />}
            </Each>
          )}
        </Each>
      </View>
    </View>
  );
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s % 60)).padStart(2, "0")}`;

export function PairPanel(props: { onDone: () => void }) {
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
    const timer = setTimeout(props.onDone, 2000);
    cleanup(() => clearTimeout(timer));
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
    <View testID="pair-panel" class="w-[320px] items-center gap-3 p-5">
      <If
        when={paired()}
        else={
          <>
            <Text class="text-[15px] font-semibold text-foreground">{t("pair.title")}</Text>
            <Text class="text-center text-[12px] text-text-secondary">{t("pair.intro")}</Text>
            <If when={p()} else={<View class="h-40 items-center justify-center"><Spinner /></View>}>
              {(pp) => (
                <>
                  <Qr rows={pp().qr} />
                  <Text class="pt-1 text-[11px] text-text-secondary">{t("pair.or_code")}</Text>
                  <Text testID="code" class="font-mono text-[30px] tracking-[0.12em] text-foreground">{code()}</Text>
                  <View class="flex-row items-center gap-1">
                    <Icon src={clock} class="h-3 w-3 tint-text-tertiary" />
                    <Text class="text-[11px] text-text-tertiary">{t("pair.expires", { time: mmss(left()) })}</Text>
                  </View>
                  <View class="flex-row items-center gap-2 self-stretch">
                    <View class="flex-1 rounded-[6px] bg-fill-hover px-2 py-1">
                      <Text class="line-clamp-1 font-mono text-[11px] text-text-secondary">{pp().link}</Text>
                    </View>
                    <Button label={copied() ? t("common.copied") : t("common.copy")} onPress={() => void copy()} testID="copy-link" />
                  </View>
                  <View class="flex-row gap-1.5 self-stretch">
                    <Icon src={shield} class="mt-0.5 h-3.5 w-3.5 tint-text-tertiary" />
                    <View class="flex-1">
                      <Text class="text-[11px] text-text-secondary">
                        {pp().included.length > 0
                          ? t("pair.routes", { n: pp().included.length, list: pp().included.map((r) => routeTitle(r)).join("、") })
                          : t("pair.no_routes")}
                      </Text>
                      <Each of={pp().left_out}>{(r) => <Text class="text-[11px] text-text-tertiary">{t("pair.left_out", { route: routeTitle(r()) })}</Text>}</Each>
                    </View>
                  </View>
                </>
              )}
            </If>
          </>
        }
      >
        {(d) => (
          <View class="h-64 items-center justify-center gap-2">
            <Text class="text-[34px]">✓</Text>
            <Text testID="paired" class="text-[15px] font-semibold text-foreground">{t("pair.paired", { name: d().name })}</Text>
          </View>
        )}
      </If>
      <View class="flex-row self-stretch justify-end pt-1">
        <Button label={t("common.done")} primary onPress={props.onDone} testID="pair-done" />
      </View>
    </View>
  );
}
