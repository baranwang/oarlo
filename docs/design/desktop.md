# Desktop app (menu bar / tray) — v1 draft, to be redesigned

The desktop app is the bridge's face on the computer: an icon in the menu bar (macOS) or the tray (Windows, Linux)
and a popover under it. No window, no Dock icon (`LSUIElement`). It answers three questions at a glance (is the
bridge running, is my phone connected, does anything wait on me) and holds the few actions that set Oarlo up.

It uses the phone's theme file and tokens (`app/nsh.json` `theme`, see [README](README.md)) at desktop density:
controls 28pt, rows 32pt, body `text-sm`, captions `text-xs`, pointer and keyboard first, hover washes on everything
pressable.

## The icon

A monochrome template image (18 × 18pt on macOS, 16px on Windows and Linux) so it follows the menu bar's light, dark
and tinted looks. The mark is the Oarlo glyph: an oar blade on a short shaft, set diagonally. States are shapes, not
colors, so they read in monochrome:

| State | Icon | Tooltip / accessible name |
| --- | --- | --- |
| Bridge stopped | The mark outlined, at 50% opacity | "Oarlo: bridge off" |
| Running, no phone connected | The mark outlined | "Oarlo: waiting for your phone" |
| Running, phone connected | The mark filled | "Oarlo: phone connected" |
| Something waits on you (any open request) | The mark filled plus the number of open requests as the status item's title (macOS: `2` beside the icon; Windows/Linux: a small badge drawn into the bitmap) | "Oarlo: 2 requests waiting" |
| The bridge failed (port in use, crash) | The mark outlined with a small `!` notch cut into its corner | "Oarlo: the bridge stopped with an error" |

Left click (or Return on the focused item) toggles the popover. Right click on Windows and Linux opens a short native
menu: Open Oarlo, Start / Stop bridge, Quit Oarlo.

## The popover

340pt wide, its height from its content up to 560pt (the session list scrolls past that). The `popover` surface with
the `border` hairline, radius 12 and the one popup shadow; on macOS 26+ the system popover material (glass), opaque
`popover` fill elsewhere. Sections are separated by hairlines and 12pt of space, each with a `text-xs` muted heading.
Inset 16pt; rows align on the 16pt edge and a second spine after the 24pt status/icon lane.

```
┌──────────────────────────────────────────┐
│ Oarlo                         [ ●━━ ]    │  header: name, bridge Switch
│ Running · 3 sessions                     │  status sentence (muted)
├──────────────────────────────────────────┤
│ Phone                                    │
│  ▯  Phone connected        since 10:42   │  (icon: lucide smartphone)
│     Pair another phone…                  │  ghost button, expands the QR
├──────────────────────────────────────────┤
│ Sessions                                 │
│  ●  Fix the login bug     Claude    ②    │  32pt rows: dot, title, agent, count
│  ◉  Refactor billing      Codex          │
│  ○  Upgrade deps          Claude         │
├──────────────────────────────────────────┤
│ Agents                                   │
│  Claude Code plugin       ✓ Installed    │
│  ChatGPT desktop (Codex)  [ Connect… ]   │
│  Codex CLI: codex --remote unix://   ⧉   │  caption, mono, copy icon button
├──────────────────────────────────────────┤
│ Launch at login                 [ ━━● ]  │
│ Quit Oarlo                         ⌘Q    │
└──────────────────────────────────────────┘
```

### Header

"Oarlo" (`text-base font-semibold`) and a status sentence under it (`text-xs`, muted), with the bridge `Switch` at the
trailing edge (accessible name "Bridge").

| Bridge | Sentence | Rest of the popover |
| --- | --- | --- |
| Starting | "Starting…" (Switch on, busy) | As stopped, dimmed |
| Running | "Running · 3 sessions" / "Running · no sessions" | All sections |
| Stopped | "Off" | One `Empty`: "The bridge is off" / "Your phone can't reach this computer while it's off." and a primary "Start bridge" button; then the footer |
| Failed | "Stopped with an error" in `destructive` | A `Notice` (danger) with the error ("Port 7600 is in use by another app.") and "Try again" |

### Phone

| State | Shows |
| --- | --- |
| Never paired / no phone connected | The pairing block, expanded: a 168pt QR code of `oarlo://pair?url=…` on a white tile (the code stays dark on light in both appearances: it is data, the one place raw black and white are allowed), "Scan with your phone's Camera" (`text-sm`), the `ws://` address in mono (one line, middle-truncated) with a copy `IconButton` ("Copy address"; on copy its icon swaps to `check` for 1.5s) |
| Connected | One row: `smartphone` icon, "Phone connected", trailing "since 10:42" (caption); under it the ghost button "Pair another phone…" which expands the pairing block in place |
| Connected, then lost | The row reads "Phone disconnected" with "last seen 10:58"; the pairing block stays collapsed |
| No Tailscale address | Above the QR code a `Notice` (attention): "Tailscale isn't running. Your phone reaches this computer through Tailscale." and the link "Open Tailscale". The QR code then holds the localhost address and is dimmed with "Only this computer can use this address" |

The token is a secret: the address is never shown in the tooltip or written to logs; the QR is only drawn inside the
open popover.

### Sessions

The live sessions from the bridge, in the phone's order (needs you, working, recent). Each row: `StatusDot`, the
title (folder when untitled, one line), the agent in muted text in a fixed lane, and a `CountBadge` when it has open
requests. Rows are information, not buttons: no hover wash, no press (answering happens on the phone or in the agent
itself). More than six rows scroll inside the section.

Empty: "No sessions" and, under it in caption, "Open Claude Code or Codex. Sessions started after the plugin is
installed show up here."

### Agents

Setup lives here, each a row with its state at the trailing edge:

| Row | States |
| --- | --- |
| Claude Code plugin | Not installed: primary sm button "Install" · Installing: the button busy "Installing…" · Installed: `success` check and "Installed" · Outdated: secondary "Update" · Failed: `destructive` "Couldn't install" with the reason as the row's caption and "Try again" |
| ChatGPT desktop (Codex) | Not connected: secondary sm "Connect…" · Asking: a confirmation dialog (below) · Connecting: busy "Relaunching ChatGPT…" · Connected: `success` check "Connected" · Refused: caption "A Codex thread was active in the last 5 minutes. Try again when it's idle." · ChatGPT not installed: the row is dimmed with "Not installed" |
| Codex CLI | A caption line, not a control: "Codex CLI: `codex --remote unix://`" with a copy `IconButton` |

"Connect…" asks first, with the system alert: title "Relaunch ChatGPT?", body "ChatGPT quits and reopens connected to
Oarlo. Quitting and reopening it yourself undoes this.", actions Cancel and Relaunch.

### Footer

"Launch at login" with a `Switch`, then "Quit Oarlo" as a ghost row with its shortcut `⌘Q` (`Ctrl+Q` elsewhere) in
muted text. Quit stops the bridge with the app; the phone shows "Can't reach your computer".

## Keyboard and accessibility

- The popover takes the focus when it opens; Tab moves through Switches and buttons in reading order; Escape closes
  it; `⌘Q` quits; `⌘C` with the address focused copies it.
- Every icon-only button has a name ("Copy address", "Copy command"); the status item's accessible name is its
  tooltip.
- States are always in words beside their dot or check.

## Motion

| Change | Motion | Reduced motion |
| --- | --- | --- |
| Popover opens / closes | The system's popover animation (macOS); a 120ms fade elsewhere | Instant |
| Hover on buttons, Switches | `accent` wash, `instant` | Same |
| Press | Scale 0.97, `fast` | Fill only |
| Bridge Switch | The platform Switch's own | — |
| Pairing block expands / collapses | `LayoutAnimation`, `base` | Instant |
| Copy icon → check → copy | Glyph swap, `base` | Instant |
| Working dot | `animate-pulse` | Static |
| Session rows come and go | Fade, `base` | Instant |
| Icon state changes | None (menu bar icons swap at once, as the system's do) | — |
