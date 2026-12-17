# Oarlo

Continue your computer’s AI coding sessions from your phone. Follow progress, send messages and respond to requests without moving your code off the host.

[Website](https://oarlo.baran.wang/) · [使用文档](https://oarlo.baran.wang/docs/) · [Documentation](https://oarlo.baran.wang/en/docs/)

## Development

- `desktop/` and `app/` — NSH desktop and phone apps.
- `bridge/` — Rust host service and CLI. `claude-plugin/` connects Claude Code.
- `site/` — Astro + Cloudflare Nimbus. Edit the [Chinese](site/src/content/docs/docs/) and [English](site/src/content/docs/en/docs/) Markdown pages together.

To develop the apps on macOS, install [mise](https://mise.jdx.dev/) and Xcode with an iOS simulator runtime. From the repository root:

```bash
mise install
cargo build --release -p oarlo
```

Run `mise run desktop` and `mise run app` in separate terminals. For a headless host, run `target/release/oarlo daemon` instead of the desktop app. Use `target/release/oarlo pair` from another terminal to get a pairing link for the simulator. Run `mise run test` for the app and bridge tests.

To run the website with Node.js 22.23.4 or newer:

```bash
npm --prefix site ci
npm --prefix site run dev
```

`npm --prefix site run build` generates the full static site in `site/dist/`.

The site reads this repository’s public [GitHub Releases](https://github.com/baranwang/oarlo/releases) for macOS, Windows and Android installers. No release token or site rebuild is needed. `PUBLIC_IPHONE_URL` is independent.
