# Oarlo 设计

| 文件 | 内容 |
| --- | --- |
| [glossary.md](glossary.md) | 名词表：主机、设备、线路、配对……界面、文档、代码都用这一套 |
| [mobile.md](mobile.md) | 移动端产品设计：多主机、线路、每个页面和状态、连不上时的提示、中英文案 |
| [desktop.md](desktop.md) | 桌面端产品设计：菜单栏弹窗 + 设置窗口，每个页面和状态、出错提示、中英文案、命令行对照 |

视觉稿在 Figma：[Oarlo](https://www.figma.com/design/uOnvvjM944eMYlXYfHd0Nh/Untitled)

| 页面 | 内容 |
| --- | --- |
| Foundations | 颜色 token，亮色和暗色 |
| Mobile | 手机端组件和全部页面，英文和中文对照 |
| Desktop | 桌面端：菜单栏和设置窗口，中文和英文对照 |
| Desktop · Directions | 桌面端的四个方向对比，选定了 A + C |
| v1 · … | 第一版，仅供对照 |

## 共同规则

- **颜色**：只用 `Oarlo · Color` 里的 token，每个 token 都引用 Tailwind v4 色板（NSH 解析 class 时用的也是这套色板），任何地方都不写颜色值。
  - `primary` 暂时是黑白墨色（品牌色未定）。
  - `live` 蓝色只用于运行中和停止。
  - `attention` 琥珀色只用于待处理的小标记。
- **图标**：分三类，都是 SVG。
  - **标识图标**用 [Kubai Icons](https://icons.kubai.design/)（MIT）的多彩分层版，每个图标一个主色，颜色取自 Kubai 官网色板。范围：侧边栏导航、列表行前的类型图标（主机、设备、线路、操作行）、请求横幅的类型标记、引导页和空状态的大图标。图标自带颜色，是「不写颜色值」的唯一例外；白色内层绑定 `surface-raised`，暗色模式下跟着变深。组件在 Figma Foundations 页「Icons · Kubai（多彩）」。
  - **控件和状态图标**继续用 Remix Icons 单色，颜色由 token 决定：箭头、关闭、勾选、加号、拖动把手、编辑、搜索、发送和停止、报错和状态标记、聊天里的工具调用行、菜单栏图标、连接图。
  - **品牌 logo**：有对应平台的地方直接用它的彩色 logo，不用单色。
    - agent：Claude Code 用 Claude 的星芒 logo，Codex 用 Codex logo（LobeHub `claude-color.svg`、`codex-color.svg`，Codex 去掉白底方块）。组件在 Mobile 页 Components 的「Agent Icon / …」。
    - 线路服务商已知时用服务商 logo：Tailscale、Cloudflare Tunnel、WireGuard（组件在 Foundations 页「Logos · 线路服务商」）。Tailscale 品牌是单色，颜色绑定 `foreground`。
    - 各 logo 先取矢量原稿，再按视觉大小对齐后放进 24 的方框：实心圆和团块类约 19，镂空或星芒类放大到 21–23，横向的 Cloudflare 按宽度 23。
  - 服务商未知时回退到 Kubai 类型图标：局域网 `wifi`、私有网络 `shield`、隧道 `link`、公网 `globe`。主机 `laptop` / `server`，设备 `smartphone` / `tablet`。
  - 悬停动效在 NSH 里怎么实现，实施时再查。
- **字体**：手机用 iOS 文字样式（SF Pro，中文苹方），桌面用 Inter（参考 my0 UI Kit），代码用 JetBrains Mono。
- **多语言**：界面文案按多语言准备，中英对照写在各页文档里，改措辞时两种语言一起改。
- **动效**：只用来说明变化（出现、离开、状态切换），开启「减弱动态效果」时全部即时完成。

`app/` 里现在的主题（`app/nsh.json`）还是第一版的暖灰加青绿配色，要等移动端实施时按上面的 token 同步。
