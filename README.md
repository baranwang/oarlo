# Oarlo

Talk to the AI coding agents on your computer (Claude Code and Codex, desktop apps and
CLIs) from your phone: your messages show up live in the session you have open on the
computer, and you answer its approvals, questions and plans from the phone, whichever
of the two answers first.

Site: https://oarlo.baran.wang

| Path | What it is |
| --- | --- |
| `desktop/` | The desktop app (NSH): a menu-bar app that runs the bridge and sets things up |
| `bridge/` | The bridge (Rust): talks to the agents, serves the phone; also the `oarlo` CLI |
| `claude-plugin/` | The Claude Code plugin the bridge installs: hooks plus a small mod |
| `app/` | The phone app (NSH, TSX), id `wang.baran.oarlo` |

## Setup

Tool versions are pinned in `mise.toml`:

```bash
mise install
cargo build --release -p oarlo
```

Then, on the computer, either the desktop app or the CLI:

- **Desktop app** (`mise run desktop`): a menu-bar icon. It runs the bridge itself, and its
  panel shows the pairing QR code, the connected phone and the live sessions, and installs
  the Claude Code plugin, connects ChatGPT, and opens at login.
- **CLI**, for those who don't want the app:

  ```bash
  target/release/oarlo install   # link the binary into ~/.oarlo/bin, install the Claude Code plugin
  target/release/oarlo daemon    # keep this running
  target/release/oarlo pair      # QR code and address for the phone
  ```

  If an `oarlo daemon` runs, the desktop app uses it instead of starting its own.

- **Claude Code** (CLI and the desktop app's Code tab): `install` adds the plugin to `~/.claude`;
  for an app with its own config folder pass `--config-dir <CLAUDE_CONFIG_DIR>`. Sessions
  started after that are picked up.
- **Codex CLI**: run it on the shared app-server, `codex --remote unix://`.
- **Codex in the ChatGPT desktop app**: `oarlo codex-desktop` relaunches ChatGPT on
  the same shared app-server (an undocumented app setting; quitting and reopening ChatGPT
  normally undoes it). It refuses while a Codex thread was active in the last 5 minutes.
- **Phone**: the bridge listens on localhost and on this Mac's Tailscale addresses only.
  Install Tailscale on both and sign in to the same account, then scan the QR code of
  `oarlo pair` with the Camera, or paste the `ws://` line into the app.

## How it works

```
phone app ──WebSocket + token, over Tailscale──▶ oarlo daemon
                                                   ├─ Claude Code: plugin hooks ──Unix socket──▶ daemon
                                                   │    PermissionRequest waits for the phone; the mod
                                                   │    delivers phone messages as the user's own and stops turns
                                                   └─ Codex: client of the shared app-server (JSON-RPC)
```

- Sessions, their messages (from Claude's transcripts and Codex's item events) and the
  open requests are one stream to the phone; see `bridge/src/server.rs` for the protocol.
- A request is answered by whoever is first, the phone or the computer; the other side
  is told it is resolved.
- State lives in `~/.oarlo` (`OARLO_HOME`): the control socket, the phone token, the
  Claude session list and each session's inbox.

## Commands

```bash
oarlo sessions | pending | watch
oarlo send [--queue] <session> <text>   # id prefix is enough
oarlo answer <id> allow | deny [reason] | pick "<question>=<label>"
oarlo stop <session>
oarlo history <session> [n]
oarlo uninstall [--config-dir D]
```

## Tests

```bash
cargo test --workspace          # bridge: Claude hooks, Codex against a fake app-server, phone server
(cd app && nsh test .)          # phone app, headless
(cd desktop && nsh test .)      # desktop panel, headless
scripts/e2e-app.sh              # app against a real bridge with a scripted Claude session
```

## Not in this version

- Push notifications: the phone sees requests while the app is open.
- A packaged desktop app: run it from the checkout for now (`nsh run desktop`); installing
  the Claude plugin from it needs the `oarlo` CLI built in the checkout.
- Antigravity.
- Handing a conversation from one agent to another.
- Windows (Claude's session inbox is a named pipe there).
