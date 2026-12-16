# Oarlo design

Oarlo is a remote for the agents on your computer. You glance at it, see who needs you, answer, and put the phone
away. The design follows from that: a quiet native surface where the only loud thing is a request waiting for you.

| File | What it covers |
| --- | --- |
| `README.md` (this) | Direction, tokens, type, spacing, icons, motion, components, copy |
| [`phone.md`](phone.md) | The phone app: every screen and state |
| [`desktop.md`](desktop.md) | The menu-bar / tray app: icon states, the popover and its states |

The phone app implements this in `app/nsh.json` (`theme`) and `app/src/ui.tsx` (the shared components). The desktop
app takes the same theme file and component vocabulary.

## Direction: a quiet instrument

- **Native first.** System font, system headers and back gesture on iOS and Android, system alerts, 44pt touch
  targets. Nothing that looks like a web page or a terminal.
- **One focal point per screen.** Status and requests carry color; everything else is ink on paper. If you squint,
  the amber "needs you" is the first thing you see, then the teal of the action you can take.
- **Content over chrome.** Assistant replies are text on the page, not bubbles. Only your own messages are filled.
  Tool calls are a single muted line each. Cards are reserved for decisions (requests).
- **Calm, not empty.** Warm off-white and warm near-black instead of pure white and black; hairlines instead of
  shadows; a pulse only where something is live.
- **Say what is true.** Every state (connecting, offline, working, ended) is written in words, never color alone.

What we avoid: gradients, glass on ordinary surfaces, brand logos of Anthropic or OpenAI (agents are named in text),
multicolored badges, emoji or text characters as icons.

## Color

All colors live in the theme (`app/nsh.json` `theme`, shadcn `cssVars`), never in components. Tokens follow the
appearance by themselves; components never use `dark:`.

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `background` | `#f7f6f3` | `#121211` | The page |
| `foreground` | `#1b1a18` | `#edebe6` | Body text |
| `card` / `popover` | `#ffffff` | `#1c1b1a` / `#232220` | Request cards, the composer field, popovers |
| `primary` | `#0e6f68` | `#5bc2b6` | The one action: send, allow, approve, connect; your bubbles; "working" |
| `primary-foreground` | `#ffffff` | `#0b2421` | Text on primary |
| `secondary` | `#ebe9e4` | `#2a2926` | Secondary buttons (deny, skip), unselected options |
| `muted` | `#efede8` | `#242321` | Code blocks, the connection strip, quiet fills |
| `muted-foreground` | `#6e6a63` | `#9c978f` | Metadata, captions, placeholders, "idle" |
| `accent` | `#e7e4de` | `#2c2b28` | Pressed rows |
| `border` | `#e3e0d9` | `#2e2d2a` | Hairlines |
| `input` | `#d9d5cd` | `#3a3835` | Field borders |
| `ring` | = `primary` | = `primary` | Focus |
| `destructive` | `#c2412d` | `#f0745f` | Errors, Unpair, Stop |
| `attention` | `#b45f06` | `#f2b04b` | "Needs you": dots, counts, the request card's edge |
| `attention-foreground` | `#ffffff` | `#2b1c05` | Text on attention (the count badge) |
| `attention-surface` | `#fbf1e2` | `#2e2416` | The connection strip while offline |
| `success` | `#2e7d4f` | `#5cc98a` | Connected (desktop: bridge running, phone connected) |

Rules:

- `primary` is spent on the next action, never on decoration. One primary button per decision.
- `attention` means "a person is needed" and nothing else. A session that needs you shows it in three places at
  most: its dot, its status word and its count.
- `destructive` is for leaving or stopping (Unpair, Stop) and errors. Deny is not destructive: it is an ordinary
  answer, so it is a secondary button.
- Agent identity is text ("Claude", "Codex"), not color.

## Type

The platform font (SF Pro, Roboto); monospace (the system's) only for commands, paths, file names and tool names.
The scale is Tailwind's, so it grows with Dynamic Type:

| Role | Class | Used for |
| --- | --- | --- |
| Display | `text-3xl font-bold` | The pairing screen's title |
| Title | `text-lg font-semibold` | Drawn page titles, card titles |
| Body | `text-base` | Messages, session titles (`font-semibold`), inputs |
| Secondary | `text-sm` | Row metadata, card text, buttons in cards |
| Caption | `text-xs` | Times, tool rows, the queue note |
| Code | `font-mono text-sm` / `text-xs` | Commands in cards / tool rows |

Sentence case everywhere, no uppercase eyebrows: the hierarchy comes from size and weight.

## Space and shape

- 4pt grid, Tailwind's scale: `gap-1` (parts of one control), `gap-2` (related controls), `gap-3` (one group),
  `gap-4` (groups, card padding, the screen's side inset), `gap-6`/`gap-8` (sections, empty states).
- The screen's leading edge is 16pt (`px-4`) everywhere: headers, rows, the strip, the composer. Row text starts on a
  second spine at 16 + 24 + 12 = 52pt, after the 24pt status lane.
- Radii: `radius` 12pt (fields, option rows), `radius-card` 20pt (request cards, bubbles), `radius-inset` 8pt (code
  blocks inside a card: 20 − 12 of padding), `rounded-full` for buttons, which are capsules, and dots.
- `border-curve: continuous` on cards and bubbles (iOS-style squircle corners where the platform has them).
- No shadows on the page. Hairlines (`border-border`) separate rows and the composer.
- Touch targets at least 44pt (`min-h-11`); icon buttons are 36pt drawn in a 44pt hit area.

## Icons

Lucide (ISC), stroked, drawn as SVG through one `Icon` component (`app/src/ui.tsx`) and tinted from tokens. Sizes:
16pt in rows and buttons, 20pt in headers, 24pt in empty states. The set in use:

| Icon | Meaning |
| --- | --- |
| `arrow-up` | Send |
| `square` | Stop |
| `chevron-left` | Back (drawn header) |
| `terminal` | Shell tool (Bash, `exec`) |
| `file-pen` | File edit/write tools |
| `search` | Read/search tools (Read, Grep, Glob) |
| `globe` | Web tools |
| `wrench` | Any other tool |
| `laptop` | Your computer (connection strip) |
| `wifi-off` | Offline |
| `circle-alert` | Errors |
| `check` | A picked option |
| `message-square` | Empty session list |

## Motion

Short, functional, native (transitions and keyframes run on the UI thread). Tokens:

| Token | Value | For |
| --- | --- | --- |
| `instant` | 120ms ease-out | Color washes |
| `fast` | 180ms, `cubic-bezier(0.22, 1, 0.36, 1)` | Presses |
| `base` | 240ms ease-in-out | A selection moving, a glyph swapping |
| `slow` | 360ms ease-out | A request card arriving |
| Press | scale 0.97 (icon buttons 0.95) | Every button and row |
| Live | `animate-pulse` | The "working" dot, the streaming caret |

The per-screen motion inventories are in [`phone.md`](phone.md#motion-inventory) and
[`desktop.md`](desktop.md#motion). Under reduced motion every transition is instant and pulses rest
(`motion-reduce:`).

## Components (`app/src/ui.tsx`)

Screens compose these; they do not write colors, radii or font sizes.

| Component | Variants / props | Notes |
| --- | --- | --- |
| `Page` | `title`, `large`, `right` | System header on iOS/Android (large title on the root); a drawn header elsewhere |
| `Button` | `variant`: `primary` · `secondary` · `ghost` · `danger`; `size`: `md` (44pt) · `sm` (36pt); `icon`, `disabled`, `busy` | Capsule; wraps `nsh/base` `Button` |
| `IconButton` | `icon`, `label` (required, for screen readers), `variant` | 36pt circle, 44pt hit area |
| `Field` | `Input` props + `invalid`, `error` | 48pt, radius 12; red border and message when invalid |
| `Icon` | `name`, `size`, `tone` | Lucide SVG tinted by a token |
| `StatusDot` | `status` | idle: hollow ring; working: teal, pulsing; waiting: amber |
| `CountBadge` | `count` | Amber capsule with the number; hidden at 0 |
| `Notice` | `tone`: `neutral` · `attention` · `danger`; `icon` | A one-line strip for connection and session states |
| `Card` | `tone`: `attention` | The request surface: card fill, 20pt radius, a 1pt attention border |
| `Code` | | Monospace block in `muted`, radius 8 |
| `Empty` | `icon`, `title`, `body` | Centered, 32pt breathing room |

## Copy

- Sentence case, no final period on labels, a period on sentences. `…` for ongoing states ("Connecting to your
  computer…") and buttons that open a dialog ("Unpair…").
- Name the agent: "Message Claude", "Claude is working". Name the computer as "your computer".
- Buttons say the result: Allow, Deny, Approve, Keep planning, Answer, Skip, Connect, Unpair, Stop.
- Errors say what happened and what to do: "That doesn't look like an Oarlo address. Run `oarlo pair` on your computer
  and paste the ws:// line."
