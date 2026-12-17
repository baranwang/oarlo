# 移动端产品设计

Oarlo 手机端（iPhone 优先，iOS 27 Liquid Glass）。名词见 [glossary.md](glossary.md)，视觉稿在 Figma 的「Mobile」页。本文讲产品层面：有哪些概念、页面、流程、状态，以及界面上怎么说。实现细节之后由技术方案反推。

## 1. 核心模型

- **一台设备可以配对多台主机**，并且同时和所有主机保持连接。哪台主机上的 agent 需要你，都能马上看到。
- **主机和线路分开。** 配对确定的是「连的是谁」（主机的身份）；线路是「怎么连过去」。一台主机可以有多条线路，设备自动挑能连通的那条。换网络、换 IP、加线路都不需要重新配对。
- **安全靠身份，不靠网络。**
  - 配对时双方互认身份：设备记住主机的身份，主机给这台设备发一个单独的凭证。
  - 连到身份不符的主机，设备拒绝连接。
  - 每台设备可以在主机上单独撤销。
  - 隧道和公网线路必须是加密连接，否则不能添加。局域网和私有网络可以不加密，因为网络本身是受信的。

## 2. 线路

| 线路类型 | 例子 | 怎么来的 |
| --- | --- | --- |
| 局域网 | 同一个 Wi-Fi 下的 `192.168.1.20` | 主机自动发现，放进配对信息 |
| 私有网络 | Tailscale、WireGuard、ZeroTier、Cloudflare WARP | 主机自动检测网卡；识别出是哪家时显示名字，否则显示「私有网络」 |
| 隧道 | Cloudflare Tunnel 给的 `https://oarlo.example.com` | 用户在主机上手动添加 |
| 公网 | 云服务器的公网 IP 或域名 | 用户在主机上手动添加（必须加密） |

规则：
- **自动选线路。** 默认按局域网、私有网络、隧道、公网的顺序尝试，用第一条能通的。用户可以在主机详情里调整优先顺序，或停用某条线路。
- **界面只显示当前用的那条**，例如「在线 · 局域网」。只有出问题时才展开说明。
- **线路自动同步。** 连上主机后，主机把它当前的线路列表发给设备。比如 Tailscale 地址变了、主机新加了一个域名，设备会自动更新，不用重新扫码。
- **官方中转**（不想折腾网络的人可以零配置使用）v1 不做，但它会作为第五种线路类型加入，界面上预留了位置。

### 2.1 连上私有网络（以 Tailscale 为例）

这是整个产品里最重要的体验。原则：**Oarlo 只看能不能连通，不管用什么工具连通。** Figma「Mobile」页「连接 · 手机端」分区画了完整流程。

- **用户不选协议。** 扫码后 App 并行测试二维码里的每条线路。确认配对页是一张检查清单（组件 RouteCheckRow），每行右侧只放一个符号或一个动作：加载圈 / 打勾 / 「连上…」/ 灰字「连不上」；原因写在副标题，不用红字。
- **系统 VPN 和 App 内登录等价。** 手机上的 Tailscale App、Surge 等工具，只要让手机进了 Tailscale 网络，Oarlo 就直接用，副标题写「通过系统 VPN」。Oarlo 不判断具体是哪个工具（iOS 也看不到）。
- **「连上…」打开同一个底部面板「连上 Tailscale 网络」**，两张卡片二选一，也可以「以后再说」：
  1. 用手机上已有的工具：用户离开 App 去打开 Tailscale 或 Surge，回到 App 时自动重新检测。
  2. 在 Oarlo 里登录：先说明会发生什么（以「Baran 的 iPhone」加入网络、不占用系统 VPN、只在 Oarlo 打开时在线），再走系统登录确认和 Tailscale 网页授权，加入后副标题写「通过 Oarlo 登录」。这是备用，不是默认。
- **不阻塞配对。** 至少一条线路能连就可以配对；都连不上时主按钮变成「重新检测」。
- **主机详情 · Tailscale**：「接入方式」写「系统 VPN」或「Oarlo 登录」；下面一行「在 Oarlo 里登录 Tailscale」作为备用入口。系统 VPN 没连上时自动用 Oarlo 的登录。
- **在外面连不上时**，首页主机分组写「连不上」，横幅一句原因加「连上…」，打开的是同一个面板。
- 措辞统一说「连上 Tailscale 网络」，不说「安装 Tailscale」。
- 待实测：iOS 上 App 内 Tailscale（嵌入库）在后台的行为。

## 3. 信息架构

```
首次使用 ──配对第一台主机──▶ 首页 ──点会话──▶ 会话
                              │
                              └──右上角──▶ 主机 ──▶ 主机详情（线路、移除）
                                            └──▶ 添加主机
```

- 一个导航栈，没有标签栏：Oarlo 只有一件主要的事，标签栏只会占地方。
- **首页**是根页面：先是「待处理」，再是按主机分组的会话。
- **会话**从首页推入：对话记录、浮动请求卡片、输入框。
- **主机**从首页右上角进入，是设备管理页：所有主机、添加主机、本设备的名字。

## 4. 页面和状态

### 4.1 首次使用（还没有任何主机）

- **欢迎**：Oarlo 标志、一句介绍，以及三种添加主机的方式。
  - 主按钮「扫描二维码」：App 内扫码，第一次用时请求相机权限。用系统相机扫也可以，会直接打开 App。
  - 次按钮「粘贴链接」。
  - 文字链接「输入地址和配对码」：给只有终端的服务器用。
- **确认配对**：扫码、粘贴或输入后先显示要连的是哪台主机，确认后再连。
  - 显示主机名、主机类型（Mac / Linux / 服务器）和找到的线路，例如「局域网、Tailscale」。
  - 按钮：「配对」「取消」。
- **连接中**：主机名，加上正在尝试的线路。
- **出错**：说明原因（见第 6 节），提供「重试」和「换一种方式」。

### 4.2 首页

- 顶部大标题「Oarlo」。连接状态写在各主机的分组标题上，不写在顶部。
- 右上角玻璃按钮打开「主机」页。有主机离线时，按钮上显示一个小点。
- **待处理**：所有主机的请求合并在一起，最老的在前。
  - 每张卡片注明来源，例如「MacBook Pro · Fix the login bug」。
  - 权限请求在卡片上直接点「拒绝 / 允许」。问题和计划点「回答」进入会话。
- **会话**：按主机分组。
  - 分组标题：「MacBook Pro · 在线 · 局域网」。
  - 每组内是正在运行和空闲的会话，最近的在前；待处理的会话只出现在上面的「待处理」里，不重复。
  - 组的顺序固定（配对顺序，可在主机页调整），不会因为状态变化跳来跳去。
  - 离线的主机缩成一行：「dev-server · 离线 · 正在重试」，点进去是主机详情。
- **只有一台主机时**不显示分组标题，看起来和单主机时代一样。
- **状态**：
  - 正常
  - 某台主机连接中：分组标题显示「连接中…」，内容保留
  - 某台主机离线：缩成一行，其余主机照常
  - 全部离线：顶部一条横幅「无法连接任何主机」，下面内容变淡
  - 没有会话：「还没有会话。在主机上打开 Claude Code 或 Codex，会话开始后会出现在这里。」

### 4.3 会话

- 导航栏标题是会话名，副标题是「主机名 · 项目」，例如「MacBook Pro · ~/work/app」。
- 对话记录：
  - 你的消息。在主机上输入的消息上方注明「来自主机」。
  - agent 的回复（Markdown）。
  - 工具调用行（图标、工具名、摘要）。
  - 「正在工作」的流光提示。
  - 加载中显示骨架屏。
- 输入框：收起时是一条玻璃胶囊，聚焦后展开成多行卡片。agent 运行中时按钮是蓝色「停止」，输入文字后变成「发送」。会话结束后输入框不可用。
- 请求是浮在输入框上方的卡片：
  - 头部：类型图标和名称，排队时显示「1 / 3」，右侧是收起按钮。
  - 下面是标题、内容和操作。
  - 收起后在对话记录里留一个小标签，点「回答问题」重新打开。
  - 在主机上被回答后，卡片消失，小标签变成「已在主机上允许」。
- **其他主机来了请求**：屏幕顶部滑下一条应用内横幅「dev-server · 权限：运行命令」，点一下跳过去，几秒后自动收起。v1 没有推送，只在 App 打开时提醒。

### 4.4 主机（设备管理）

- 列表：每台主机一行。
  - 图标按类型区分：Mac 用笔记本图标，服务器用服务器图标。
  - 名字。
  - 状态和当前线路，例如「在线 · 局域网」、「离线 · 3 小时前在线」。
  - 待处理数。
- 可以拖动调整顺序。这个顺序就是首页分组的顺序。
- 底部：「添加主机」。
- 最下面一组「本设备」：本设备名称，例如「Baran 的 iPhone」，主机的设备页里显示的就是这个名字，可以修改。

### 4.5 主机详情

- 顶部：主机图标、名字（点击可重命名）、状态。
- **线路**：每条线路一行，显示类型、地址、状态（使用中 / 可连接 / 无法连接 / 已停用）。
  - 点开单条线路：完整地址、最近一次连接成功的时间、「测试连接」「停用」。
  - 「编辑顺序」：拖动调整优先级。
  - 说明文字：「Oarlo 会自动使用能连通的线路。要添加隧道或公网地址，请在主机上设置。」
- **Agent**：这台主机上可用的 agent，例如 Claude Code、Codex，只展示不能操作。
- **信息**：配对时间、主机系统。
- 最下面「移除主机」，红色。移除前用系统提示框确认：「移除 MacBook Pro？此设备将不再连接这台主机。要重新连接需要再次配对。」

### 4.6 添加主机

- 和首次使用相同的三种方式：扫描二维码、粘贴链接、输入地址和配对码。
- **手动添加**：
  - 地址框：支持 `主机名:端口`、IP 或 `https://` 域名。
  - 配对码框：6 位，由主机上的 `oarlo pair` 显示，10 分钟内有效。
  - 地址不加密且不是局域网或私有网络地址时，直接拦下：「公网地址必须使用加密连接（https）。」
- **扫到已经配对过的主机**：不新增，只更新它的线路，提示「已更新 MacBook Pro 的线路」。

## 5. 视觉规则（v2）

- **所有尺寸都是 token，落在 4 的网格上**（和桌面端同一条，`node scripts/check-tokens.mjs` 两边都查）：间距和尺寸用 Tailwind 间距刻度（1 步 = 4），不用半步、不写任意值；字号用 `app/nsh.json` 里的 iOS 字号 token，行高都是 4 的倍数：`text-large-title` 34/40、`text-title-1` 28/36、`text-title-2` 22/28、`text-title-3` 20/24、`text-body` 17/24、`text-callout` 16/20、`text-subheadline` 15/20、`text-label` 14/20、`text-footnote` 13/16、`text-caption` 12/16；圆角用 Tailwind 的档位（卡片 `rounded-3xl` 24、弹层 `rounded-4xl` 32）。代码里传数字的尺寸写成 `steps(n)`。
- **各平台用各自的控件**（2026-12-17）：
  - iOS：页头、大标题、返回按钮和导航栏按钮交给 UIKit（`NavPage` 的 `headerLargeTitle`、`ios.headerRightItems`）；按钮是 UIKit 的 `UIButton`（`app/ext/oarlo-app`：主操作 prominent glass，其他 glass，文字按钮 plain，危险操作红字玻璃）；输入栏等浮层用系统的 Liquid Glass（`glassEffect`）。
  - Android（和网页版）：导航栏用 NSH 的原生 toolbar；按钮按 Material 3 画：主操作 filled、其他 outlined、文字按钮 text、危险操作用 error 色描边，高 40 / 56、全圆角、标签 14 / 16 medium；浮层用 M3 的实色容器，不用玻璃。NSH 的安卓包不经 Gradle、Activity 不是 Material 主题，用不了 `MaterialButton`。还没在安卓设备上验证。
- 列表行：上下各 3 步，至少 12 步高；单行（`text-body`）48，标题加一行说明（`text-footnote`）64。

- 黑白为主：主操作是 `primary` 墨色胶囊按钮。蓝色 `live` 只用于运行中提示和停止按钮；琥珀色 `attention` 只用于待处理的小圆点、数字和类型小字，不做整块底色。
- 玻璃只用在悬浮的部件上：导航按钮、输入框、请求卡片、横幅。内容区是平的。
- 只用 iOS 文字样式，最小 13pt。中文用苹方（PingFang SC），代码用 JetBrains Mono。
- 圆角：浮动卡片 28，内嵌卡片 22，控件 14–16，按钮是全圆角胶囊。左右边距 20。
- 颜色只用 Oarlo · Color 里的 token，token 全部引用 Tailwind 色板。
- 图标：分界见 [README](README.md)。agent 标识和线路服务商用 Kubai 风格的品牌图标（Claude Code 用 Claude 星芒）。设计稿和实现都用 SVG：NSH 的 `Image` 可以直接导入 `.svg`，品牌图标自带颜色，不加 `tint-*`。以后接入新的 agent，先取官方矢量，再按 README 的方法重画和定大小。

## 6. 连不上时怎么说

按失败原因和线路类型给出具体提示，不只说「连接失败」：

| 情况 | 中文 | English |
| --- | --- | --- |
| 只有私有网络线路，全部不通 | 只能通过私有网络连接这台主机。请检查手机上的 Tailscale 或 WireGuard 是否开着。 | This host is only reachable over a private network. Check that Tailscale or WireGuard is on on this device. |
| 只有局域网线路，不在同一网络 | 你和这台主机不在同一个网络里。 | You're not on the same network as this host. |
| 隧道或域名不通 | 无法访问 oarlo.example.com。请检查主机上的隧道是否在运行。 | Can't reach oarlo.example.com. Check that the tunnel on the host is running. |
| 主机可达，但 Oarlo 服务没运行 | 找到了主机，但 Oarlo 没有在运行。 | Found the host, but Oarlo isn't running there. |
| 身份不符 | 这不是你配对的那台主机，已停止连接。 | This isn't the host you paired with. Oarlo stopped connecting. |
| 设备被撤销 | 这台主机已不再接受此设备。如需继续使用，请重新配对。 | This host no longer accepts this device. Pair again to keep using it. |
| 配对码过期或错误 | 配对码无效或已过期，请在主机上重新运行 oarlo pair。 | That pairing code is invalid or has expired. Run oarlo pair on the host again. |
| 公网地址未加密 | 公网地址必须使用加密连接（https）。 | Public addresses must use an encrypted connection (https). |

## 7. 界面文案（中英对照）

实施时 App 支持多语言，这张表就是第一版文案。改措辞时两列一起改。

| 位置 | 中文 | English |
| --- | --- | --- |
| 欢迎页介绍 | 在手机上和主机里的 Claude Code、Codex 对话。 | Talk to Claude Code and Codex on your hosts, from your phone. |
| 添加方式 | 扫描二维码 / 粘贴链接 / 输入地址和配对码 | Scan QR code / Paste link / Enter address and code |
| 确认配对 | 和「MacBook Pro」配对？ | Pair with "MacBook Pro"? |
| 确认配对按钮 | 配对 / 取消 | Pair / Cancel |
| 连接中 | 正在连接 MacBook Pro… | Connecting to MacBook Pro… |
| 首页大标题 | Oarlo | Oarlo |
| 待处理分组 | 待处理 · 2 | Needs you · 2 |
| 主机分组标题 | MacBook Pro · 在线 · 局域网 | MacBook Pro · Online · Local network |
| 离线主机行 | dev-server · 离线 · 正在重试 | dev-server · Offline · Retrying |
| 全部离线横幅 | 无法连接任何主机 | Can't reach any host |
| 空状态标题 | 还没有会话 | No sessions yet |
| 空状态说明 | 在主机上打开 Claude Code 或 Codex，会话开始后会出现在这里。 | Open Claude Code or Codex on a host. Sessions show up here as soon as they start. |
| 会话状态 | 待处理 / 运行中 / 空闲 / 已结束 | Needs you / Working / Idle / Ended |
| 来自主机 | 来自主机 | From the host |
| 正在工作 | 正在工作 | Working |
| 输入框占位 | 给 Claude 发消息 | Message Claude |
| 输入框不可用 | 这个会话已结束 / 离线时无法发送 | This session has ended / Can't send while offline |
| 停止 / 发送 | 停止 / 发送 | Stop / Send |
| 请求类型 | 权限 / 问题 / 计划 | Permission / Question / Plan |
| 排队 | 1 / 3 | 1 of 3 |
| 权限标题 | 运行命令 / 编辑文件 / 访问网页 | Run a command / Edit a file / Fetch a page |
| 权限操作 | 拒绝 / 允许 | Deny / Allow |
| 问题操作 | 跳过 / 发送（多题时：下一题） | Skip / Send (several questions: Next) |
| 其他答案 | 其他答案… | Other answer… |
| 计划操作 | 继续规划 / 批准 | Keep planning / Approve |
| 收起后的标签按钮 | 回答问题 / 查看权限 / 查看计划 | Answer question / Review permission / Review plan |
| 已在主机上回答 | 已在主机上允许 | Allowed on the host |
| 其他主机的横幅 | dev-server · 权限：运行命令 | dev-server · Permission: Run a command |
| 主机页标题 | 主机 | Hosts |
| 添加主机 | 添加主机 | Add host |
| 本设备 | 本设备 · 名称 | This device · Name |
| 主机详情分组 | 线路 / Agent / 信息 | Routes / Agents / About |
| 线路状态 | 使用中 / 可连接 / 无法连接 / 已停用 | In use / Reachable / Unreachable / Off |
| 线路类型 | 局域网 / 私有网络 / 隧道 / 公网 | Local network / Private network / Tunnel / Public address |
| 线路操作 | 测试连接 / 停用 / 编辑顺序 | Test connection / Turn off / Edit order |
| 线路说明 | Oarlo 会自动使用能连通的线路。要添加隧道或公网地址，请在主机上设置。 | Oarlo uses whichever route works. To add a tunnel or public address, set it up on the host. |
| 移除主机 | 移除主机 | Remove host |
| 移除确认 | 移除 MacBook Pro？此设备将不再连接这台主机。要重新连接需要再次配对。 | Remove MacBook Pro? This device will stop connecting to it. To connect again, pair again. |
| 移除确认按钮 | 取消 / 移除 | Cancel / Remove |
| 线路已更新 | 已更新 MacBook Pro 的线路 | Updated routes for MacBook Pro |
| 操作失败 | 无法停止 agent · 重试 | Couldn't stop the agent · Retry |
| 欢迎页提示 | 在主机上运行 oarlo pair 显示二维码。 | Run oarlo pair on your host to show a QR code. |
| 出错页按钮 | 重试 / 换一种方式 | Retry / Try another way |
| 连不上的标题 | 无法连接 MacBook Pro | Can't reach MacBook Pro |
| 只有一台主机时的分组标题 | 会话 | Sessions |
| 主机详情字段 | 名称 / 配对时间 / 系统 / 线路类型 / 最近连接 / 地址 | Name / Paired / System / Route type / Last connected / Address |
| 手动添加字段 | 地址 / 配对码 | Address / Pairing code |
| 被撤销后的按钮 | 重新配对 | Pair again |
| 离线横幅按钮 | 立即重试 | Retry now |
| 编辑顺序 | 编辑 / 完成 | Edit / Done |
| 在主机上回答后的提示 | 已在主机上回答 | Answered on the host |
| 主机页底部说明 | 拖动可调整首页上主机的顺序。 | Drag to change the order of hosts on the home screen. |
| 本设备名称说明 | 主机的「设备」页会显示这个名称。 | Hosts show this name on their Devices page. |
| 地址框说明 | 可以是主机名和端口、IP 地址或 https:// 地址。 | A host name and port, an IP address, or an https:// address. |
| 配对码说明 | 由主机上的 oarlo pair 显示，10 分钟内有效。 | Shown by oarlo pair on the host. It's valid for 10 minutes. |
| 停用线路说明 | 停用后，Oarlo 不会再尝试这条线路，其他线路照常使用。 | When this route is off, Oarlo won't try it. Other routes keep working. |
| 身份不符（标题 / 正文） | 这不是你配对的那台主机 / 已停止连接。 | This isn't the host you paired with / Oarlo stopped connecting. |
| 回答失败 | 无法发送你的回答，请重试。 | Couldn't send your answer. Try again. |
| 待处理卡片来源行 | MacBook Pro · 权限 · 运行命令 | MacBook Pro · Permission · Run a command |
| 待处理卡片按钮 | 回答 | Answer |
| 权限详情 | Bash · 位于 ~/work/app | Bash · in ~/work/app |
| 多题进度 | 问题 1 / 2 | Question 1 of 2 |
| 多选提示 | 可多选 | Choose any |
| 计划标题 | 批准这个计划？ | Approve this plan? |
| 会话结束分隔 | 会话已结束 · 10:14 | Session ended · 10:14 |
| 相对时间 | 刚刚 / 12 分钟 / 1 小时 | now / 12m / 1h |
| 主机分组：连接中 | 连接中… | Connecting… |
| 离线主机详情 | 离线 · 3 小时前在线 | Offline · Online 3 hours ago |
| 日期 | 2026年12月12日 / 今天 9:12 | Dec 12, 2026 / Today, 9:12 |
| 主机详情字段（补） | 状态 | Status |
| 添加主机说明 | 在主机上运行 oarlo pair，它会显示二维码、链接和配对码。 | Run oarlo pair on the host. It shows a QR code, a link and a pairing code. |

## 8. 不在 v1 里

推送通知、语音输入、附件、官方中转、Antigravity、在不同 agent 之间转交会话。
