#!/usr/bin/env bash
# Runs the phone app (headless, live network) against a real bridge with a scripted
# Claude session: history, a permission request, a question, a plan, sending and stopping.
# Usage: scripts/e2e-app.sh   (needs `cargo` and `nsh`, e.g. through `mise exec --`)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cargo build -q --manifest-path "$ROOT/Cargo.toml" -p oarlo-bridge
BIN="$ROOT/target/debug/oarlo-bridge"
export OARLO_HOME=$(mktemp -d)
PORT=${OARLO_E2E_PORT:-7611}
export OARLO_LISTEN=127.0.0.1:$PORT OARLO_CODEX_SOCKET=off
SID=e2e-session
T="$OARLO_HOME/transcript.jsonl"
PIDS=()
CONFIG="$ROOT/app/e2e/config.json"
cleanup() { kill "${PIDS[@]}" 2>/dev/null || true; wait 2>/dev/null || true; echo '{ "url": null }' > "$CONFIG"; rm -rf "$OARLO_HOME"; }
trap cleanup EXIT

"$BIN" daemon 2>"$OARLO_HOME/daemon.log" & PIDS+=($!)
for _ in $(seq 50); do [ -S "$OARLO_HOME/bridge.sock" ] && [ -f "$OARLO_HOME/token" ] && break; sleep 0.1; done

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

printf '{ "url": "ws://127.0.0.1:%s/?token=%s" }\n' "$PORT" "$(cat "$OARLO_HOME/token")" > "$CONFIG"
(cd "$ROOT/app" && nsh test e2e/flow.test.tsx)

check() { python3 -I -c "import json,sys; d=json.load(open('$OARLO_HOME/$1'))['hookSpecificOutput']['decision']; assert $2, d; print('ok', '$1')"; }
check out-permission 'd["behavior"]=="allow"'
check out-question 'd["updatedInput"]["answers"]=={"Pick a color?":"Blue"}'
check out-plan 'd["behavior"]=="allow" and d["updatedInput"]["plan"].startswith("## Plan")'
[ "$(cat "$DIR/stop-result")" = stopped ] && echo "ok stop"
echo "e2e passed"
