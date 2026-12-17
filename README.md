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

- **Desktop app** (`mise run desktop`): a menu-bar icon (off / waiting / online / problem)
  with a popover, and a settings window: overview with a connection diagram, devices
  (revoke), routes (order, switches, Tailscale, private-network and public addresses,
  Cloudflare tunnel), agents (Claude Code plugin, ChatGPT, Codex CLI), activity (what devices
  did, 30 days), general (open at login, port, language, reset credentials, uninstall), the
  pairing panel and a first-run guide. It runs the bridge itself. English and Chinese.
- **CLI**, for those who don't want the app:

  ```bash
  target/release/oarlo install   # link the binary into ~/.oarlo/bin, install the Claude Code plugin
  target/release/oarlo daemon    # keep this running
  target/release/oarlo pair      # QR code, link and pairing code for a new device
  ```

  If an `oarlo daemon` runs, the desktop app uses it instead of starting its own.

- **Claude Code** (CLI and the desktop app's Code tab): `install` adds the plugin to `~/.claude`;
  for an app with its own config folder pass `--config-dir <CLAUDE_CONFIG_DIR>`. Sessions
  started after that are picked up.
- **Codex CLI**: run it on the shared app-server, `codex --remote unix://`.
- **Codex in the ChatGPT desktop app**: `oarlo codex-desktop` relaunches ChatGPT on
  the same shared app-server (an undocumented app setting; quitting and reopening ChatGPT
  normally undoes it). It refuses while a Codex thread was active in the last 5 minutes.
- **Phone**: run `oarlo pair` (or open the menu-bar panel) and scan its QR code with the
  phone's camera, paste its link into the app, or type an address and the 6-digit code.
  One phone can pair with several hosts and stays connected to all of them.

  The bridge listens on localhost and this host's local-network and private-network
  (Tailscale, WireGuard, ZeroTier) addresses, never 0.0.0.0, and tells paired devices its
  routes as they change. A tunnel or public address is added by hand and must be
  encrypted: `oarlo route add wss://oarlo.example.com`. Terms: `docs/design/glossary.md`.

## How it works

```
phone app ──WebSocket over a route (LAN, private network, tunnel)──▶ oarlo daemon
                                                   ├─ Claude Code: plugin hooks ──Unix socket──▶ daemon
                                                   │    PermissionRequest waits for the phone; the mod
                                                   │    delivers phone messages as the user's own and stops turns
                                                   └─ Codex: client of the shared app-server (JSON-RPC)
```

- Sessions, their messages (from Claude's transcripts and Codex's item events) and the
  open requests are one stream to the phone; see `bridge/src/server.rs` for the protocol.
- Pairing: a code (single use, 10 minutes, locked for a minute after 5 wrong tries) gets
  the device its own credential. On every connection the device and the host prove to each
  other that they hold it (HMAC over each side's nonce), so the credential never crosses the
  network after pairing, and the device refuses a host that is not the one it paired with.
  `oarlo revoke <device>` disconnects a device and refuses it from then on.
- A request is answered by whoever is first, the phone or the computer; the other side
  is told it is resolved.
- State lives in `~/.oarlo` (`OARLO_HOME`): the control socket, this host's id and name
  (`host.json`), the paired devices and their credentials (`devices.json`, mode 600), routes
  added by hand, the Claude session list and each session's inbox.

## Commands

```bash
oarlo pair | devices | status | routes | activity
oarlo revoke <device>                  # id prefix is enough
oarlo reset-credentials                # every device pairs again
oarlo route add <url> [--public] | route rm <url> | route off|on <url>
oarlo tunnel setup                     # a Cloudflare Tunnel from your account
oarlo tunnel add --token <t> [--url <https://host>] | tunnel rm | tunnel check
oarlo service on|off | port <number>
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
scripts/e2e-app.sh              # app against two real bridges: pairing, a scripted Claude session
```

## Not in this version

- Push notifications: the phone sees requests while the app is open.
- Signed, notarized builds. `mise run package-desktop` makes `Oarlo.app` (unsigned); installing
  the Claude plugin from it needs the `oarlo` CLI (built in the checkout, or linked by
  `oarlo install`).
- In-app QR scanning: scan with the system camera, which opens the app.
- Signing in to Tailscale inside Oarlo (phone or desktop): the entries are there and say so;
  use the Tailscale app or Surge.
- Cloudflare sign-in by OAuth: it needs an OAuth app registered with Cloudflare for a domain
  of ours. The tunnel set-up uses an API token from a pre-filled template link instead.
- Reordering hosts and routes by dragging: the edit mode moves them with up and down buttons.
- Antigravity.
- Handing a conversation from one agent to another.
- Windows (Claude's session inbox is a named pipe there).
