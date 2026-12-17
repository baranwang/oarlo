#!/usr/bin/env bash
# Runs the phone app (headless, live network) against two real bridges, "Host A" with a
# scripted Claude session (history, a permission request, a question, a plan, sending,
# stopping) and "Host B" with one waiting permission: pairing by link and by address and
# code, the merged "Needs you", the host pages, removing a host.
# Usage: scripts/e2e-app.sh   (needs `cargo` and `nsh`, e.g. through `mise exec --`)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cargo build -q --manifest-path "$ROOT/Cargo.toml" -p oarlo
BIN="$ROOT/target/debug/oarlo"
export OARLO_HOME=$(mktemp -d) OARLO_CODEX_SOCKET=off
HOME_B=$(mktemp -d)
PORT=${OARLO_E2E_PORT:-7611}
PORT_B=$((PORT + 1))
SID=e2e-session
T="$OARLO_HOME/transcript.jsonl"
PIDS=()
CONFIG="$ROOT/app/e2e/config.json"
cleanup() { kill "${PIDS[@]}" 2>/dev/null || true; wait 2>/dev/null || true; echo '{ "url": null }' > "$CONFIG"; rm -rf "$OARLO_HOME" "$HOME_B"; }
trap cleanup EXIT

echo '{"name":"Host A"}' > "$OARLO_HOME/host.json"
echo '{"name":"Host B"}' > "$HOME_B/host.json"
OARLO_LISTEN=127.0.0.1:$PORT "$BIN" daemon 2>"$OARLO_HOME/daemon.log" & PIDS+=($!)
OARLO_HOME=$HOME_B OARLO_LISTEN=127.0.0.1:$PORT_B "$BIN" daemon 2>"$HOME_B/daemon.log" & PIDS+=($!)
for _ in $(seq 50); do [ -S "$OARLO_HOME/bridge.sock" ] && [ -S "$HOME_B/bridge.sock" ] && break; sleep 0.1; done
sleep 0.3

cat > "$T" <<JSON
{"type":"custom-title","customTitle":"Fix the login bug"}
{"type":"user","uuid":"u0","origin":{"kind":"human"},"message":{"content":"Why does login fail?"}}
{"type":"assistant","uuid":"a0","message":{"content":[{"type":"text","text":"Earlier reply from **Claude**."}]}}
JSON
hook() { echo "$1" | "$BIN" hook; }
ev() { printf '{"session_id":"%s","cwd":"/work/app","transcript_path":"%s","hook_event_name":"%s"%s}' "$SID" "$T" "$1" "${2:-}"; }
hook "$(ev SessionStart)"
hook "$(ev UserPromptSubmit ',"prompt":"go"')"

# Stands in for the Oarlo plugin inside Claude: heartbeat, and the inbox it delivers.
DIR="$OARLO_HOME/sessions/$SID"
mkdir -p "$DIR/inbox"
(
  while true; do
    date +%s > "$DIR/plugin"
    for f in "$DIR"/inbox/*.json; do
      [ -e "$f" ] || continue
      python3 -I - "$f" "$T" "$DIR" <<'PY'
import json, sys, uuid
f, t, d = sys.argv[1:]
m = json.load(open(f))
if m.get("stop"):
    open(d + "/stop-result", "w").write("stopped")
else:
    with open(t, "a") as out:
        out.write(json.dumps({"type": "user", "uuid": str(uuid.uuid4()), "origin": {"kind": "plugin", "name": "oarlo", "asUser": True}, "message": {"content": m["text"]}}) + "\n")
        out.write(json.dumps({"type": "assistant", "uuid": str(uuid.uuid4()), "message": {"content": [{"type": "text", "text": "echo: " + m["text"]}]}}) + "\n")
PY
      rm -f "$f"
    done
    sleep 0.2
  done
) & PIDS+=($!)

# Three requests the phone answers, as Claude's PermissionRequest hooks would wait.
hook "$(ev PermissionRequest ',"tool_name":"Bash","tool_input":{"command":"npm test"}')" > "$OARLO_HOME/out-permission" & PIDS+=($!)
sleep 0.3
hook "$(ev PermissionRequest ',"tool_name":"AskUserQuestion","tool_input":{"questions":[{"question":"Pick a color?","header":"Color","multiSelect":false,"options":[{"label":"Red","description":""},{"label":"Blue","description":""}]}]}')" > "$OARLO_HOME/out-question" & PIDS+=($!)
sleep 0.3
hook "$(ev PermissionRequest ',"tool_name":"ExitPlanMode","tool_input":{"plan":"## Plan\n1. Fix login\n2. Add a test"}')" > "$OARLO_HOME/out-plan" & PIDS+=($!)
sleep 0.3

# Host B: one session with a permission waiting.
TB="$HOME_B/transcript.jsonl"
echo '{"type":"custom-title","customTitle":"Upgrade dependencies"}' > "$TB"
evb() { printf '{"session_id":"b-session","cwd":"/srv/api","transcript_path":"%s","hook_event_name":"%s"%s}' "$TB" "$1" "${2:-}"; }
OARLO_HOME=$HOME_B hook "$(evb SessionStart)"
OARLO_HOME=$HOME_B hook "$(evb PermissionRequest ',"tool_name":"Bash","tool_input":{"command":"npm install"}')" > "$HOME_B/out-permission" & PIDS+=($!)
sleep 0.3

# A link for host A (as its QR code carries) and a code for host B (typed by hand).
code_of() { python3 -I -c "import json,socket,sys; s=socket.socket(socket.AF_UNIX); s.connect(sys.argv[1]); s.sendall(b'{\"op\":\"pair_code\"}\\n'); print(json.loads(s.makefile().readline())[sys.argv[2]])" "$1/bridge.sock" "$2"; }
printf '{ "url": "%s", "b": { "address": "127.0.0.1:%s", "code": "%s" } }\n' "$(code_of "$OARLO_HOME" link)" "$PORT_B" "$(code_of "$HOME_B" code)" > "$CONFIG"
# E2E_TARGET=ios runs the flow in the simulator instead of headless (and saves screenshots of the chat).
(cd "$ROOT/app" && nsh test e2e/flow.test.tsx ${E2E_TARGET:+--target "$E2E_TARGET"})

check() { python3 -I -c "import json,sys; d=json.load(open('$OARLO_HOME/$1'))['hookSpecificOutput']['decision']; assert $2, d; print('ok', '$1')"; }
check out-permission 'd["behavior"]=="allow"'
check out-question 'd["updatedInput"]["answers"]=={"Pick a color?":"Blue"}'
check out-plan 'd["behavior"]=="allow" and d["updatedInput"]["plan"].startswith("## Plan")'
[ "$(cat "$DIR/stop-result")" = stopped ] && echo "ok stop"
python3 -I -c "import json; d=json.load(open('$HOME_B/out-permission'))['hookSpecificOutput']['decision']; assert d['behavior']=='allow', d; print('ok host B permission')"
python3 -I -c "import json; d=json.load(open('$OARLO_HOME/devices.json')); assert d[0]['name']=='My phone', d; print('ok device paired with host A')"
echo "e2e passed"
