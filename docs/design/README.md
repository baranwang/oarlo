# Oarlo 设计

| 文件 | 内容 |
| --- | --- |
| [glossary.md](glossary.md) | 名词表：主机、设备、线路、配对……界面、文档、代码都用这一套 |
| [mobile.md](mobile.md) | 移动端产品设计：多主机、线路、每个页面和状态、连不上时的提示、中英文案 |
| [desktop.md](desktop.md) | 桌面端产品设计：菜单栏弹窗 + 设置窗口，每个页面和状态、出错提示、中英文案、命令行对照 |

视觉稿在 Figma：[Oarlo](https://www.figma.com/design/uOnvvjM944eMYlXYfHd0Nh/Untitled)。文件里只保留定稿；探索稿（v1、v2、桌面端四个方向）在版本历史「清理前（保留全部探索稿）」里。

| 页面 | 内容 |
| --- | --- |
| Logo | Logo 的全部形态：字标、符号、App 图标（浅色 / 深色 / 着色 / 透明）、菜单栏状态、Favicon，以及颜色、留白、最小尺寸 |
| Foundations | 颜色 token（亮色和暗色）、Kubai 图标、Kubai 风格的品牌图标 |
| Mobile | 手机端组件和全部页面，英文和中文对照；「连接 · 手机端」是配对和连接流程 |
| Desktop | 桌面端：菜单栏和设置窗口，中文和英文对照；「连接 · 主机端」是线路、Tailscale 和隧道的设置流程 |

## 共同规则

- **颜色**：只用 `Oarlo · Color` 里的 token，每个 token 都引用 Tailwind v4 色板（NSH 解析 class 时用的也是这套色板），任何地方都不写颜色值。
  - `primary` 暂时是黑白墨色（品牌色未定）。
  - 品牌色是 Tailwind `cyan`，用在 logo 和 App 图标；logo 的「oar」用 `zinc`。取值：桨 `cyan-500→600`，圈 `cyan-600→700`，「oar」`zinc-700→900`，深色背景上 `zinc-50→300`。不用 `blue`，因为 `live` 蓝已经表示运行中和停止，Kubai 图标也多是蓝色；不用 `teal`，因为太接近 `success` 绿。
  - `live` 蓝色只用于运行中和停止。
  - `attention` 琥珀色只用于待处理的小标记。
- **图标**：分三类，都是 SVG。
  - **标识图标**用 [Kubai Icons](https://icons.kubai.design/)（MIT）的多彩分层版，每个图标一个主色，颜色取自 Kubai 官网色板。范围：侧边栏导航、列表行前的类型图标（主机、设备、线路、操作行）、请求横幅的类型标记、引导页和空状态的大图标。图标自带颜色，是「不写颜色值」的唯一例外；白色内层绑定 `surface-raised`，暗色模式下跟着变深。组件在 Figma Foundations 页「Icons · Kubai（多彩）」。
  - **控件和状态图标**继续用 Remix Icons 单色，颜色由 token 决定：箭头、关闭、勾选、加号、拖动把手、编辑、搜索、发送和停止、报错和状态标记、聊天里的工具调用行、菜单栏图标、连接图。
  - **品牌图标**：Kubai 没有的品牌，按官方矢量轮廓重画成 Kubai 风格（渐变、描边、投影、高光），组件在 Foundations 页「品牌图标（Kubai 风格）」，名字是 `Brand/…`。目前 11 个：
    - Agent：Claude（Claude Code）、Codex（Codex、Codex CLI）、ChatGPT
    - 私有网络：Tailscale、WireGuard、ZeroTier
    - 隧道：Cloudflare（Cloudflare WARP 暂用它）
    - 接入工具：Surge
    - 主机系统：macOS、Linux、Windows
    - Tailscale、ChatGPT、macOS 品牌是单色，主色绑定 `foreground`，深色模式自动变白。
    - 大小用等面积归一化（Nick Sherman 比例归一化，系数 0.5）：外框面积开方和 Kubai 图标的中位数对齐，外框不超过 19 px（24 格里）。新加品牌按同样的方法算。
    - 和 Kubai 图标一样放：列表行里是「小方块 + 4」，例如 24 的方块放 28 的图标。agent 标识（`Agent Icon / …`）里放大 1.6 倍，让图形占满 24 的框。
    - 改画品牌图形可能不符合对方的品牌规范，正式发布前要再核对。
  - 服务商未知时回退到 Kubai 类型图标：局域网 `router`、私有网络 `shield`、隧道 `link`、公网 `globe`。主机 `laptop` / `server`，设备 `smartphone` / `tablet`。
  - 图标按意思选，不按外形相近选：
    - 侧边栏：概览 `layout-dashboard`、设备 `tablet-smartphone`（设备包括手机和平板）、线路 `route`（一条从 A 到 B 的路）、Agent `bot`（AI 助手，不用终端）、活动 `history`、通用 `settings`。
    - 权限请求 `key-round`（正在请求授权；盾牌加勾像「已通过」）、提问 `circle-help`、计划 `list-checks`。
    - 首页空状态 `messages`（空的是会话列表）；测试连接 `radar`（探测），停用 `ban`。
  - 桌面端悬停时播放 Kubai 的动效：`scripts/kubai-canvas.mjs` 用 Kubai 自己的渲染代码采样，编译成画布指令和动画轨道（`desktop/src/kubai-motion.json`），由 `desktop/src/kubai-motion.tsx` 交给 NSH 原生动画值播放：桌面端鼠标悬停在控件上时播放，手机端点一下控件播放一次（到悬停姿态再回来）。手机端的播放器和数据是 `scripts/icons.py` 复制过去的。
- **Logo**：形状已定（「oarlo」，l 是一支桨，lo 是桨和桨架）。原稿和生成脚本在 logo 那边的 `brand/final`。Figma 里单独一页「Logo」：左边「Logo · 组件」是组件，右边「Logo · 总览」是所有形态和规范：
  - `Logo/Lockup`：Color（浅色背景）、Dark（深色背景）、Reverse（全白，放在品牌色或图片上）、Mono（单色，跟随 foreground）。
  - `Logo/Symbol`：只有「lo」，空间不够放字标时用。Color、Mono、Reverse。
  - `Logo/Favicon`：为 16 px 对过像素的「lo」。小于 24 px 时用它。
  - 留白：四周至少留「o」高度的一半。最小尺寸：字标宽 80 px，符号 24 px。
  - `Logo/App icon`：设计稿里的静态 App 图标，四种外观 Light、Dark、Tinted、Clear Light / Dark。手机首次使用页的 `AppMark` 用它。
  - `Logo/Menu bar`：菜单栏模板图标（16 pt，单色）。Off 50% 透明；Waiting 圈是空心；Online 圈填实；Problem 右下角一个实心小点，周围留空隙。
  - 正式的 iOS 和 macOS 图标是 [`icon/Oarlo.icon`](icon/Oarlo.icon)（Icon Composer 格式）：桨和圈两个 Liquid Glass 图层，浅色背景 `cyan-600`，深色背景 `zinc-900`，图层颜色都是 Tailwind 值。各模式的渲染在 [`icon/previews`](icon/previews)，用 `icon/make.py` 重新生成。NSH 0.9 只认一张 PNG，所以打包后由 `scripts/app-icon.sh` 用 `actool` 把它编译进 App（`Assets.car`）、重新签名，iOS 和 macOS 都是；`nsh run` 的 Dock 用 `icon/export-macos.sh` 让系统渲染出的 `desktop/assets/appicon-macos.png`。Android、Windows、Linux 和网页仍用满幅的 `assets/appicon.png`。
- **资源**：`assets/` 里是从设计源导出的 SVG（logo、菜单栏模板图标、Kubai 明暗两套、品牌图标），`python3 assets/build.py` 重新生成。
- **字体**：手机用 iOS 文字样式（SF Pro，中文苹方），桌面用 Inter（参考 my0 UI Kit），代码用 JetBrains Mono。
- **多语言**：界面文案按多语言准备，中英对照写在各页文档里，改措辞时两种语言一起改。
- **动效**：只用来说明变化（出现、离开、状态切换），开启「减弱动态效果」时全部即时完成。

`app/` 里现在的主题（`app/nsh.json`）还是第一版的暖灰加青绿配色，要等移动端实施时按上面的 token 同步。
