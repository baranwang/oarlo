# Oarlo desktop

The menu-bar app: it runs the bridge daemon (the `oarlo` library, linked through
`ext/oarlo-desktop`), shows the pairing QR code, the connected phone and the live
sessions, and sets things up (the Claude Code plugin, ChatGPT on the shared Codex
server, opening at login).

```bash
nsh run desktop          # from the repository root, with `mise exec --`
```

If an `oarlo daemon` is already running, the app uses that one instead of starting its own.
