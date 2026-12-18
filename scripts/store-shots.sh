#!/usr/bin/env bash
# The App Store screenshots of the phone app, from the iOS simulator, over two live bridges.
# Usage: scripts/store-shots.sh <zh-Hans|en-US> <phone|tablet> <simulator name or UDID>
#   phone: an iPhone of 6.9" (iPhone 18 Pro Max), tablet: an iPad of 13" (iPad Pro 13-inch (M5)),
#   duo: an iPhone Duo (466 points wide: the phone layout)
# Writes app/store/<locale>/screenshots/<phone|tablet>/01.png … 04.png (what `nsh publish ios` uploads).
set -euo pipefail
LOCALE=$1 CLASS=$2 DEVICE=$3
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cargo build -q --manifest-path "$ROOT/Cargo.toml" -p oarlo
BIN="$ROOT/target/debug/oarlo"
export OARLO_HOME=$(mktemp -d) OARLO_CODEX_SOCKET=off
HOME_B=$(mktemp -d)
PORT=${OARLO_E2E_PORT:-7621}
PORT_B=$((PORT + 1))
PIDS=()
CONFIG="$ROOT/app/e2e/store.json"
cleanup() { kill "${PIDS[@]}" 2>/dev/null || true; wait 2>/dev/null || true; echo '{ "url": null }' > "$CONFIG"; rm -rf "$OARLO_HOME" "$HOME_B"; }
trap cleanup EXIT

if [ "$LOCALE" = zh-Hans ]; then
  HOST_A="MacBook Pro" HOST_B="开发服务器" TITLE_B="升级依赖"
  T1="修复登录失败的问题" U1="登录一直失败，帮我看看原因"
  A1="我先看了登录流程：令牌过期后没有刷新，请求带着旧令牌被服务器拒绝。我会改刷新逻辑，再补一个测试。"
  T2="重构支付模块" U2="把支付模块里重复的校验合并一下"
  A2="校验逻辑在三处各写了一遍。合并之前，我想先问你一件事。"
  T3="给设置页补测试" U3="设置页现在没有测试，补上"
  A3="我读完了设置页的代码，先列一个方案，你确认后再动手。"
  CMD="npm test -- auth" CMD_B="npm install"
  QUESTION="失败后要保留用户已填的内容吗？" Q_HEADER="体验" OPT1="保留" OPT2="清空"
  PLAN='## 方案\n1. 为每个设置项写一个渲染测试\n2. 覆盖保存失败时的提示\n3. 把测试接入 CI'
else
  HOST_A="MacBook Pro" HOST_B="Dev server" TITLE_B="Upgrade dependencies"
  T1="Fix the login bug" U1="Login keeps failing, can you find out why?"
  A1="I read the login flow: the token isn't refreshed once it expires, so the server rejects the request. I'll fix the refresh and add a test."
  T2="Refactor payments" U2="Merge the duplicated validation in the payments module"
  A2="The validation is written three times. Before I merge it, I'd like to ask you something."
  T3="Test the settings page" U3="The settings page has no tests. Add some"
  A3="I've read the settings page code. Here is a plan; tell me if it's right before I start."
  CMD="npm test -- auth" CMD_B="npm install"
  QUESTION="Keep what the user already filled in after a failure?" Q_HEADER="UX" OPT1="Keep it" OPT2="Clear it"
  PLAN='## Plan\n1. A render test for every setting\n2. Cover the message when saving fails\n3. Run the tests in CI'
fi
echo "{\"name\":\"$HOST_A\"}" > "$OARLO_HOME/host.json"
echo "{\"name\":\"$HOST_B\"}" > "$HOME_B/host.json"
OARLO_LISTEN=127.0.0.1:$PORT "$BIN" daemon 2>"$OARLO_HOME/daemon.log" & PIDS+=($!)
OARLO_HOME=$HOME_B OARLO_LISTEN=127.0.0.1:$PORT_B "$BIN" daemon 2>"$HOME_B/daemon.log" & PIDS+=($!)
for _ in $(seq 50); do [ -S "$OARLO_HOME/bridge.sock" ] && [ -S "$HOME_B/bridge.sock" ] && break; sleep 0.1; done
sleep 0.3

hook() { echo "$1" | "$BIN" hook; }
# One session per kind of request: a request's buttons are native, which the test driver can't press.
session() { # <id> <title> <user line> <assistant line> <file the agent read>
  local t="$OARLO_HOME/$1.jsonl"
  python3 -I - "$t" "$2" "$3" "$4" "$5" <<'PY'
import json, sys
t, title, user, assist, tool = sys.argv[1:]
rows = [
  {"type": "custom-title", "customTitle": title},
  {"type": "user", "uuid": "u0", "origin": {"kind": "human"}, "message": {"content": user}},
  {"type": "assistant", "uuid": "a0", "message": {"content": [
    {"type": "tool_use", "name": "Read", "input": {"file_path": tool}},
    {"type": "text", "text": assist}]}},
]
open(t, "w").write("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n")
PY
  hook "$(printf '{"session_id":"%s","cwd":"/work/app","transcript_path":"%s","hook_event_name":"SessionStart"}' "$1" "$t")"
  hook "$(printf '{"session_id":"%s","cwd":"/work/app","transcript_path":"%s","hook_event_name":"UserPromptSubmit","prompt":"go"}' "$1" "$t")"
  mkdir -p "$OARLO_HOME/sessions/$1"
  ( while true; do date +%s > "$OARLO_HOME/sessions/$1/plugin"; sleep 1; done ) & PIDS+=($!)
}
ask() { # <session id> <tool> <tool input as JSON>
  hook "$(printf '{"session_id":"%s","cwd":"/work/app","transcript_path":"%s","hook_event_name":"PermissionRequest","tool_name":"%s","tool_input":%s}' "$1" "$OARLO_HOME/$1.jsonl" "$2" "$3")" > /dev/null & PIDS+=($!)
  sleep 0.4
}
session s1 "$T1" "$U1" "$A1" src/auth/login.ts
ask s1 Bash "{\"command\":\"$CMD\"}"
session s2 "$T2" "$U2" "$A2" src/payments/validate.ts
ask s2 AskUserQuestion "{\"questions\":[{\"question\":\"$QUESTION\",\"header\":\"$Q_HEADER\",\"multiSelect\":false,\"options\":[{\"label\":\"$OPT1\",\"description\":\"\"},{\"label\":\"$OPT2\",\"description\":\"\"}]}]}"
session s3 "$T3" "$U3" "$A3" src/settings/Settings.tsx
ask s3 ExitPlanMode "{\"plan\":\"$PLAN\"}"

TB="$HOME_B/transcript.jsonl"
printf '{"type":"custom-title","customTitle":"%s"}\n' "$TITLE_B" > "$TB"
evb() { printf '{"session_id":"b-session","cwd":"/srv/api","transcript_path":"%s","hook_event_name":"%s"%s}' "$TB" "$1" "${2:-}"; }
OARLO_HOME=$HOME_B hook "$(evb SessionStart)"
OARLO_HOME=$HOME_B hook "$(evb PermissionRequest ",\"tool_name\":\"Bash\",\"tool_input\":{\"command\":\"npm install\"}")" > /dev/null & PIDS+=($!)
sleep 0.4

code_of() { python3 -I -c "import json,socket,sys; s=socket.socket(socket.AF_UNIX); s.connect(sys.argv[1]); s.sendall(b'{\"op\":\"pair_code\"}\\n'); print(json.loads(s.makefile().readline())[sys.argv[2]])" "$1/bridge.sock" "$2"; }
OUT="$ROOT/app/store/$LOCALE/screenshots/$CLASS"; mkdir -p "$OUT"; rm -f "$OUT"/*.png
# The Duo runs once per picture: the driver finds no back button in its simulator.
if [ "$CLASS" = duo ]; then ONLIES="0 1 2 3"; else ONLIES=all; fi
for ONLY in $ONLIES; do
python3 -I - "$CONFIG" "$(code_of "$OARLO_HOME" link)" "127.0.0.1:$PORT_B" "$(code_of "$HOME_B" code)" "$LOCALE" "$OUT" "$T1" "$T2" "$T3" "$U1" "$U2" "$U3" "$CLASS" "$ONLY" <<'PY'
import json, sys
f, url, addr, code, locale, out, t1, t2, t3, u1, u2, u3, cls, only = sys.argv[1:]
json.dump({"url": url, "b": {"address": addr, "code": code}, "locale": locale, "out": out,
           "titles": [t1, t2, t3], "lines": [u1, u2, u3], "wide": cls == "tablet", "only": int(only) if only != "all" else "all"}, open(f, "w"), ensure_ascii=False)
PY
# The app follows the simulator's language, not the test's `locale`: set it, with the simulator off.
if [ "$LOCALE" = zh-Hans ]; then LANGUAGE=zh-Hans REGION=zh_CN; else LANGUAGE=en REGION=en_US; fi
xcrun simctl shutdown "$DEVICE" 2>/dev/null || true
xcrun simctl boot "$DEVICE"
xcrun simctl spawn "$DEVICE" defaults write -g AppleLanguages -array "$LANGUAGE"
xcrun simctl spawn "$DEVICE" defaults write -g AppleLocale -string "$REGION"
xcrun simctl shutdown "$DEVICE"
(cd "$ROOT/app" && mise exec -- nsh test e2e/store.test.tsx --target ios --device "$DEVICE")
done
python3 "$ROOT/scripts/flatten-pngs.py" "$OUT" >/dev/null # App Store Connect refuses an alpha channel
ls "$OUT"
