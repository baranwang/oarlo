# Oarlo

Talk to the AI coding agents on your computer (Claude Code, Codex, Antigravity) from your phone: messages show up live in the desktop app, and you can answer approvals and questions or hand a conversation to another agent.

Site: https://oarlo.baran.wang

| Path | What it is |
| --- | --- |
| `app/` | Phone app (NSH: TSX UI, Rust in `app/ext/`), id `wang.baran.oarlo` |
| `bridge/` | Desktop bridge (Rust): talks to the agents, serves the phone over Tailscale |

## Setup

Tool versions are pinned in `mise.toml`:

```bash
mise install
```

## Run

```bash
mise run bridge   # desktop bridge
mise run app      # phone app on the iOS simulator
mise run test     # bridge and app tests
```
