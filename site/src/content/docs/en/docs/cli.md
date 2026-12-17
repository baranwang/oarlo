---
title: CLI reference
description: For people who already use Oarlo in a terminal. Pairing through the desktop app does not require these commands.
sidebar:
  order: 5
---

If you use the desktop app, see the [quickstart](/en/docs/). This reference assumes `oarlo` already works in your terminal. Replace angle brackets with your values. Square brackets mark optional arguments.

## Start and inspect the service

```bash
oarlo daemon
```

Without the desktop app, keep the service running in its own terminal. Run other commands in a second terminal.

- `oarlo status`: show connected devices, Codex connection status and a session summary.
- `oarlo service on` / `oarlo service off`: accept connections or disconnect and refuse devices without uninstalling.
- `oarlo port <number>`: change the service port from its default of `7600`. Update the tunnel target too if you have one.
- `oarlo watch`: stream events as JSON lines. Press Ctrl+C to stop listening.

## Devices and activity

- `oarlo pair`: show a QR code, pairing link and code.
- `oarlo devices`: list paired devices.
- `oarlo activity [--device <id>]`: inspect device activity for the last 30 days.
- `oarlo revoke <device>`: revoke one device. A unique ID prefix works.
- `oarlo reset-credentials`: revoke all devices. Every device must pair again.

## Sessions and requests

Use `oarlo sessions` for session IDs and `oarlo pending` for request IDs. They aren’t interchangeable.

- `oarlo history <session> [n]`: read recent chat items, default 50.
- `oarlo send <session> "message"`: send a message. Use `oarlo send --queue <session> "message"` to wait for the current turn to finish.
- `oarlo stop <session>`: stop the current turn. Session IDs accept unique prefixes.
- `oarlo answer <id> allow`: approve a permission request or plan. Check the request first.
- `oarlo answer <id> deny [reason]`: decline with an optional reason.
- `oarlo answer <id> pick "question=label"`: answer a question. Separate multiple choices with commas and pass each question as a separate argument.

## Routes and tunnels

- `oarlo routes`: list routes in connection order with their status.
- `oarlo route add <url> [--public]`: register a route. Use `wss://` for public and tunnel addresses.
- `oarlo route off <url>` / `oarlo route on <url>`: disable or enable a route.
- `oarlo route rm <url>`: remove a manually added route.
- `oarlo tunnel setup`: configure Cloudflare Tunnel with an API token.
- `oarlo tunnel add --url <https://host>`: connect a tunnel for which you run `cloudflared`. With `--token <token>`, Oarlo runs it instead. Tokens may remain in shell history.
- `oarlo tunnel check` / `oarlo tunnel rm`: test a tunnel or remove its local configuration.

## Plugins and local data

- `oarlo install [--config-dir <dir>] [--from <source>]`: install the Claude Code plugin with an optional config directory and marketplace source.
- `oarlo uninstall [--config-dir <dir>]`: remove the plugin and CLI link. This does not revoke devices.
- `oarlo codex-desktop`: restart ChatGPT on macOS to use the shared server. Review the [limitations](/en/docs/agents/) first.

Host identity, device credentials, routes and session state live in `~/.oarlo` by default. To change it, set `OARLO_HOME` to the same directory for the service and CLI. Keep `devices.json` and the whole directory private.
