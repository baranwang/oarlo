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
- **图标**：界面用 Remix Icons，agent 标识用 LobeHub Icons 的单色 SVG，都是 SVG，颜色由 token 决定。
  - 待定：界面图标方向改为 [Kubai Icons](https://icons.kubai.design/) 多彩分层风格（每个图标一个主色，主色取自色板 token）。配色和暗色方案（`soft` 变体）还要调；悬停动效在 NSH 里怎么实现待查。试验稿在 Figma Desktop 页「Kubai 多彩图标试验」。
- **字体**：手机用 iOS 文字样式（SF Pro，中文苹方），桌面用 Inter（参考 my0 UI Kit），代码用 JetBrains Mono。
- **多语言**：界面文案按多语言准备，中英对照写在各页文档里，改措辞时两种语言一起改。
- **动效**：只用来说明变化（出现、离开、状态切换），开启「减弱动态效果」时全部即时完成。

`app/` 里现在的主题（`app/nsh.json`）还是第一版的暖灰加青绿配色，要等移动端实施时按上面的 token 同步。
