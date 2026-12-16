# Phone app

Three places, one stack: **Pair** (until paired) → **Sessions** → **Chat**. No tab bar, no settings screen: the only
setting is which computer you are paired with, and it lives on the Sessions screen.

```
Pair ──paired──▶ Sessions ──tap a row──▶ Chat
  ▲                 │
  └────Unpair…──────┘
```

The data comes from the bridge (`bridge/src/server.rs`): sessions (`agent`, `title`, `cwd`, `status`, `pending`,
`can_send`, `can_stop`, `updated`), chat items (`user` / `assistant` / `tool`), and requests (`permission`,
`question`, `plan`).

## Pair

The first screen, and the one after Unpair. Full-bleed, no header, content centered in the safe area and lifted above
the keyboard.

```
                                    
  Oarlo                              display, 3xl bold
  Talk to Claude Code and Codex      body, muted
  on your computer.

  ① Run  oarlo pair  on your computer          steps: 24pt number circle (muted fill),
  ② Scan its QR code with the Camera           text-sm, `oarlo pair` in mono
  ③ Or paste the address it prints

  ┌──────────────────────────────────┐
  │ ws://100.x.y.z:7600/?token=…     │         Field, 48pt, mono placeholder
  └──────────────────────────────────┘
  ⓘ That doesn't look like an Oarlo …          error (only when invalid)

  (            Connect             )           primary capsule, full width

  Tailscale on both devices, same account.     caption, muted, bottom
```

| State | What changes |
| --- | --- |
| Empty | Connect is enabled (pressing it with nothing shows the error, which explains what to paste) |
| Invalid address | Field border `destructive`, the error line under it with `circle-alert`; it clears on the next edit |
| Valid | The app stores the address and goes to Sessions at once; reaching the computer is shown there |
| Opened by an `oarlo://pair?url=…` link | Same as valid, from any screen: the system Camera reads the QR code and opens the app |

Scanning inside the app is deliberately not offered: the system Camera already reads the code, and it keeps the app
free of a camera permission.

## Sessions

The root page. iOS: system header with a large title "Sessions" that collapses on scroll; Android and the web: a
drawn header with the title.

```
  Sessions                                   large title
 ┌─────────────────────────────────────┐
 │ ▢ Your computer          Unpair…    │     connection strip (Notice)
 │   Connected · 100.64.1.2            │
 └─────────────────────────────────────┘
  ●  Fix the login bug                2m     row: status lane · title · time
     Needs you · Claude · ~/work/app   ②     status word in attention, count badge
 ───────────────────────────────────────
  ◉  Refactor billing               now      working dot pulses
     Working · Codex · ~/billing
 ───────────────────────────────────────
  ○  Upgrade deps                    3h      idle: hollow ring, muted
     Idle · Claude · ~/web
```

**Order**: needs you, then working, then the most recently updated (`sorted()` in `Sessions.tsx`). No section
headers: the dots and words already group the list, and a list rarely holds more than a handful.

**Row** (min 64pt, `px-4 py-3`, pressed: `accent` fill): a 24pt status lane with `StatusDot`; the title (`text-base
font-semibold`, one line; the folder when the session has no title); a second line `Status · Agent · ~/path`
(`text-sm`, one line, the status word in its color: attention / primary / muted); trailing, the relative time
(`now`, `5m`, `2h`, `3d`, caption) above a `CountBadge` with the number of open requests.

**Connection strip** (top, outside the list, `px-4 py-3`): a 32pt circle with `laptop` (or `wifi-off`), two lines,
and `Unpair…` as a small ghost button in `destructive`.

| Connection | Strip |
| --- | --- |
| online | `muted` fill; "Your computer" / "Connected · 100.64.1.2" |
| connecting | `muted` fill; "Connecting to your computer…" with a small pulsing dot |
| offline | `attention-surface` fill, `wifi-off`; "Can't reach your computer. Retrying…" / "Check that the bridge is running and Tailscale is on." The rows below stay, dimmed to 60%: they may be out of date |

| List | What shows |
| --- | --- |
| Sessions | The rows |
| No sessions, online | `Empty` with `message-square`: "No sessions yet" / "Open Claude Code or Codex on your computer. With the Oarlo plugin and the bridge running, they show up here." |
| No sessions, not online | Nothing under the strip: the strip already says why |

**Unpair…** asks first with the system alert: title "Unpair from this computer?", body "To pair again, run
oarlo pair on your computer." (plain text: alerts draw no code), actions Cancel and Unpair (destructive). Unpair forgets the address and returns to Pair.

## Chat

A pushed page. Title: the session title ("Session" when it has none; an ended session keeps its last title). Back returns to Sessions (system back, swipe,
Android back).

```
  ‹ Sessions     Fix the login bug
 ─────────────────────────────────────
                     ┌──────────────┐
                     │ Why does     │       your message: primary capsule-ish bubble,
                     │ login fail?  │       right, max 85%, radius 20
                     └──────────────┘
  The session cookie is set on the         assistant: Markdown on the page, full width,
  wrong path, so **every** request …       selectable
  ⌘ Bash · npm test                        tool row: icon + mono name + summary, caption
  ✎ Edit · src/auth.ts
 ─────────────────────────────────────
  ◉ Claude is working              Stop    activity line (Notice): working / needs you / ended
 ┌─────────────────────────────────────┐
 │ ▲ Allow Bash?            1 of 3     │   request card (attention edge)
 │ ┌─────────────────────────────────┐ │
 │ │ npm test                        │ │   Code block
 │ └─────────────────────────────────┘ │
 │ 2 more waiting after this one       │
 │ (    Deny    )  (     Allow     )   │   secondary + primary, equal width
 └─────────────────────────────────────┘
 ┌─────────────────────────────┐  (↑)      composer: Field + send IconButton
 │ Message Claude              │
 └─────────────────────────────┘
```

### Messages

- **Yours** (`user`, including what you typed at the computer): `primary` fill, `primary-foreground` text, right
  aligned, max 85% wide, radius 20, `px-4 py-2`. Selectable.
- **The agent's** (`assistant`): Markdown (`TextView`), full width, body size, no bubble; code in the theme's mono.
  Selectable.
- **Tool calls** (`tool`): one line, `text-xs`, `muted-foreground`: a 16pt icon by tool (terminal / file-pen /
  search / globe / wrench), the tool name in mono, a dot, the summary, two lines at most. Consecutive tools stack with
  4pt between them; other items are 12pt apart.
- **History**: the last 100 items load when the page opens; the list is inverted, so it opens at the newest.
- **Streaming**: new items arrive as the agent writes them and append at the bottom; while the session is working,
  the activity line pulses.

### Activity line

One `Notice` row between the transcript and the composer, always in the same place, so state and Stop never move:

| Session | Line |
| --- | --- |
| idle | Hidden |
| working | Pulsing primary dot, "Claude is working"; trailing `Stop` (ghost, destructive, `square` icon) when `can_stop` |
| waiting | Attention dot, "Claude needs you"; trailing `Stop` when `can_stop` |
| ended (gone from the bridge) | `muted`, "This session has ended."; the composer is read-only with "Session ended" |
| an action failed | The bridge's error in `destructive` with `circle-alert` (below the card, above the composer) |

### Requests

Requests show one at a time, oldest first, in a `Card` above the composer (the answer is where the thumb is). The
card has the `card` fill, radius 20, a 1pt `attention` border and 16pt padding. When more are queued, its header shows
"1 of 3" and its foot "2 more waiting after this one". Answered on the computer, the card leaves by itself.

| Kind | Title | Body | Actions |
| --- | --- | --- | --- |
| Permission (command, file, web …) | "Allow Bash?" (the tool name) | What it does in a `Code` block: the command, file path, URL or pattern; six lines at most | Deny (secondary), Allow (primary) |
| Question (`AskUserQuestion`) | The question | Options as full-width rows (radius 12, `secondary` fill, label + description; picked: `primary` border and `check`); multi-select toggles; an "Other answer" field under them | Skip (secondary), Answer (primary, enabled once every question has an answer). A single single-choice question is answered by its tap. |
| Plan (`ExitPlanMode`) | "Approve this plan?" | The plan as Markdown, scrolling inside the card up to 288pt | Keep planning (secondary), Approve (primary) |

Both buttons are equal width, so the decision reads as a choice, not a confirmation.

### Composer

A `Field` (multiline, grows to about five lines, radius 20) and a 36pt round `IconButton` with `arrow-up` in
`primary`, disabled (`muted` fill) while the field is empty or the session cannot take messages. Return sends. It sits
above the keyboard and the home indicator.

## Motion inventory

| Change | Motion | Reduced motion |
| --- | --- | --- |
| Press on any button | Scale 0.97 (icon buttons 0.95), `fast`; fill deepens | Fill only |
| Press on a row | `accent` wash, `instant` | Same |
| Page push / pop | The platform's own (UINavigationController, Android predictive back) | The platform's |
| Working dot, activity line, connecting dot | `animate-pulse`, while the state lasts | Static |
| Status word changes (idle → working) | Color fades, `instant` | Instant |
| A request card arrives / leaves | Rises 8pt and fades in, `slow`; leaves by fading, `base` | Instant |
| The next queued request replaces the answered one | Same as arriving | Instant |
| A message arrives | Appends at the end; the inverted list keeps the reader at the newest | Same |
| An option is picked | Border and check fade in, `instant` | Instant |
| Send button enables | Fill fades from `muted` to `primary`, `instant` | Instant |
| Field error appears | Fades in, `fast` | Instant |
| Connection strip changes | Fill and text cross-fade, `instant` | Instant |
| Drag, swipe | None besides the system back swipe and the list's scroll | — |
