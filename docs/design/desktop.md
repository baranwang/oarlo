# 桌面端产品设计

Oarlo 主机端（macOS 优先）。名词见 [glossary.md](glossary.md)，视觉稿在 Figma 的「Desktop」页。方向是探索阶段 A（原生设置窗口）和 C（菜单栏优先）的组合，四个方向的对比稿在 Figma 版本历史「清理前（保留全部探索稿）」里。

## 1. 定位

桌面端是主机的控制面板，不是第二个聊天窗口。会话内容和请求在 agent 自己的 App 里都看得到，人坐在主机前时用不着 Oarlo。桌面端只做四件事：

1. **装好**：Oarlo 服务在运行，agent 都接上了。
2. **连上**：配对设备，管理线路。
3. **放心**：哪些设备能连这台主机、谁在线、设备远程做过什么，可以撤销。
4. **出问题时能查**：说清哪里坏了、怎么修。

所以桌面端没有对话记录，也不能回答请求。

**没有图形界面的主机**（云服务器、开发容器）只有 `oarlo` 命令行。桌面端能做的事，命令行都要能做，见第 8 节。

## 2. 形态

- **菜单栏图标 + 弹窗**：平时只看这个。看一眼状态，做两三个快捷操作。
- **设置窗口**：点「打开 Oarlo…」才出现，像 macOS「系统设置」里的一个面板，用来管理设备、线路、Agent、活动和通用设置。关掉窗口 Oarlo 照常在菜单栏运行。
- 没有程序坞图标。窗口打开时临时出现在程序坞和 ⌘Tab 里，关掉后消失。

## 3. 菜单栏图标

单色模板图标（logo 的「lo」，Figma 组件 `Logo/Menu bar`），随菜单栏的亮暗自动变色。状态靠形状区分，不靠颜色：

| 状态 | 图标 | 悬停提示 |
| --- | --- | --- |
| 服务已关闭 | 圈空心，50% 透明 | Oarlo · 服务已关闭 |
| 运行中，没有设备在线 | 圈空心 | Oarlo · 等待设备连接 |
| 运行中，有设备在线 | 圈填实 | Oarlo · 1 台设备在线 |
| 有问题（服务出错、某条线路连不上） | 圈空心，右下角一个实心小圆点 | Oarlo · 隧道无法连接 |

不显示待处理数：人在主机前时 agent 自己的 App 已经在提醒。

## 4. 菜单栏弹窗

宽 320，内容从上到下，没有内容的分组不出现：

1. **头部**：主机图标、主机名、「Oarlo 服务运行中 · 端口 7600」，右侧服务开关。
2. **问题**（只在有问题时出现）：一条红色提示，写原因和一个修复按钮，例如「隧道没有响应，检查 cloudflared 是否在运行 · 重新检测」。有多个问题只显示最严重的一条，后面加「还有 1 个问题」，点开进窗口概览页。
3. **设备**：在线设备，每行显示名称和线路，例如「Baran 的 iPhone · 局域网」。没有设备在线时显示「没有设备在线」。最多 3 行。
4. **菜单项**：配对设备… ⌘N、打开 Oarlo… ⌘,、退出 Oarlo ⌘Q。

状态：

| 状态 | 弹窗 |
| --- | --- |
| 一切正常 | 头部 + 设备 + 菜单项 |
| 有问题 | 头部 + 问题 + 设备 + 菜单项 |
| 服务已关闭 | 头部（开关关闭）+ 「Oarlo 服务已关闭，设备无法连接这台主机。」+ 主按钮「启动」+ 菜单项 |
| 服务出错 | 头部（状态红字）+ 「端口 7600 被其他程序占用」+「更换端口…」「重试」+ 菜单项 |
| 首次使用（设置未完成） | 头部 +「还差 2 步就能用手机连接这台主机」+ 主按钮「继续设置」+ 菜单项 |
| 还没有配对设备 | 头部 +「还没有配对设备」+ 主按钮「配对设备…」+ 菜单项 |

## 5. 设置窗口

820×560，最小 720×480。左侧半透明侧边栏，顶部是主机卡片（主机名 + 服务状态），下面是页面列表，每页一个彩色小图标。有问题的页面在侧边栏右侧显示红色数字。内容区是分组表单，和系统设置一致。

### 5.1 概览

- **顶部**：一句结论加一张缩小的连接示意图（借方向 B）：左边设备，中间这台主机，右边 agent，线路是中间的连线。正在用的线路实线，可用的虚线，连不上的红色断线。
  - 结论示例：「一切就绪」「隧道无法连接，其他一切正常」「Oarlo 服务已关闭」。
- **有问题时**：问题排在最上面，每条一行，写原因和修复按钮。
- **下面三组**，每组几行，点行进对应页面：线路、设备、Agent。

### 5.2 设备

- 已配对设备列表：名称、状态（在线 · 局域网 · 10:42 起 / 离线 · 昨天 21:14 在线）、配对时间。
- 每行右侧「撤销…」，确认框：「撤销 Baran 的 iPad？这台设备将无法再连接这台主机，需要重新配对才能使用。」按钮「取消」「撤销」。
- 右上角「配对设备…」打开配对面板（见 5.7）。
- 空状态：「还没有配对设备。用手机上的 Oarlo 扫码即可配对。」+「配对设备…」。

### 尺寸和行高

- **所有尺寸都是 token，落在 4 的网格上**：间距和尺寸用 Tailwind 的间距刻度（1 步 = 4，`h-1` 是 4、`h-2` 是 8），不用半步（`1.5` 是 6）也不写 `[13px]` 这类任意值；字号和行高用 `desktop/nsh.json` 里的字号 token，行高都是 4 的倍数：`text-tiny` 10/12、`text-caption` 11/16、`text-small` 12/16、`text-body` 13/16、`text-callout` 14/20、`text-title` 15/20、`text-display` 20/24、`text-code` 28/32；圆角只用 4、8、12、16（`rounded-sm`、`rounded-lg`、`rounded-xl`、`rounded-2xl`）。代码里传数字的尺寸（图标、窗口、连接图）写成步数 `steps(n)`。`node scripts/check-tokens.mjs` 检查这一条（`mise run test` 里也会跑）。
- **行高规则**（列表行和表单行一样，单位是步）：上下各 2 + 内容高度；内容高度 = max(6, 文字块)，6 是图标框和控件的高度；文字块单行是一行 `text-body`（4），两行是 `text-body` 加一行 `text-caption`（4 + 4）。所以单行 2 + 6 + 2 = 10 步（40），两行 2 + 8 + 2 = 12 步（48）。代码里是 `desktop/src/ui.tsx` 的 `ROW`。
- Figma 里有不在网格上的数值（14、10、5、18 等），实现时一律取最近的 4 的倍数。

### 5.3 线路

- **线路按「手机需要什么才能连上」分三类**（2026-12-17 改，取代原来单独的 Tailscale 行）。类别决定怎么添加、详情里写什么；列表本身不按类别分组：
  - **局域网**：手机和这台 Mac 在同一个网络。自动检测，没有可添加的。
  - **私有网络**：手机和这台 Mac 装着同一个组网工具（Tailscale、ZeroTier、WireGuard、Surge Ponte……），在任何网络下都能连。系统里有这个工具的网卡时自动出现；检测不到时（比如应用在内部运行 Tailscale，或 Surge Ponte）手动添加。没有哪个工具单独占一行。
  - **公网地址**：手机什么都不用装，在任何网络下都能连。Oarlo 建的 Cloudflare 隧道，或用户已有的地址（自己运行的隧道、自己的服务器）。
  - 所有线路一个列表，就是设备尝试的顺序：从上往下，连上一条就停。顺序不分类别，右键「上移」「下移」可以在整个列表里移动（2026-12-17 改，原来只能在同类里移动）。新出现的线路排在后面，彼此之间按 局域网 → 私有网络 → 公网地址。
  - 只有局域网时，下面放一块提示「现在只能在局域网里连」，说明两种办法，并给「私有网络…」「公网地址…」两个按钮。
  - 每行同一个结构：图标、名字（网络名，如 Tailscale；没有名字时写类别）、来源（如「通过 Surge」）、地址、状态、开关。点一行或右键「详情…」打开详情：地址、类别、网络、来源、状态，可以测试、停用；手动添加的还能「编辑…」（用添加时的面板，带上原来的内容；改了地址也保留它在列表里的位置和开关）和移除。右键菜单同样有「编辑…」。
- **「添加线路…」是菜单，两项**：
  - 这期不内置 Tailscale 节点（不做「在 Oarlo 里登录 Tailscale」）：用户用自己的组网工具。内置节点等 tailscale-rs 可用于生产后再考虑，跟踪在 baranwang/oarlo#3。
  - **私有网络…**：选网络（Tailscale / ZeroTier / WireGuard / Surge Ponte / 其他），填这台 Mac 在上面的名字或地址；Surge Ponte 填 Ponte 名称，生成 `名称.sgponte`。下面的说明随所选网络变化。
  - **公网地址…**：两张卡片，「用 Cloudflare 新建隧道」和「我已有地址」（填地址；粘贴隧道令牌时由 Oarlo 运行 `cloudflared`）。
- **新建隧道**（「添加线路… → 公网地址… → 用 Cloudflare 新建隧道」）：
  - **用 Cloudflare 账号登录（推荐）**：浏览器里授权一次（Cloudflare OAuth，授权码 + PKCE，不让用户复制密钥），只申请隧道和 DNS 的编辑权限。授权后选一个托管在 Cloudflare 上的域名、填子域名，Oarlo 依次建隧道、加 DNS 记录、启动 `cloudflared`。之后 `cloudflared` 用隧道自己的令牌运行，授权不再需要。
  - 账号里没有域名：说明原因，给「去 Cloudflare 添加域名」和「改用私有网络」。
  - 临时隧道（`trycloudflare.com`）地址每次重启都会变，在外面的设备拿不到新地址，v1 不做常驻线路。
  - 实现时确认：第三方 OAuth 能不能申请隧道和 DNS 的编辑权限（`GET /client/v4/oauth/scopes`）。不能的话退回「API 令牌模板链接」（权限预先勾好，用户创建后粘贴回来）。公开 OAuth 应用需要验证我们自己的域名。
- 公网地址必须是加密连接，填 `http://` 或 `ws://` 时直接拦下：「隧道和公网地址必须使用加密连接（https）。」
- 说明：「配对过的设备会自动收到新线路，不用重新配对。」
- 连不上的线路，展开写原因和修复按钮。

### 5.4 Agent

| Agent | 状态 | 操作 |
| --- | --- | --- |
| Claude Code | 未安装 / 安装中 / 已安装 / 有更新 / 安装失败 | 安装插件 / 更新 / 重试；已安装后可「卸载…」 |
| Codex（ChatGPT 桌面版） | 未安装 ChatGPT / 未连接 / 已连接 / 暂时无法连接 | 「连接…」先确认：「重新打开 ChatGPT？ChatGPT 会退出并重新打开，接入 Oarlo。自己退出再打开 ChatGPT 会取消接入。」 |
| Codex CLI | 可用 | 显示命令 `codex --remote unix://` 和拷贝按钮 |

- 「暂时无法连接」写明原因：「过去 5 分钟内有 Codex 会话在运行，空闲后再试。」
- 顶部一行汇总：「3 个会话进行中 · 1 个请求在等待」，只给数字，不给内容。

### 5.5 活动

设备远程做过的事，用来安全审计，不是看对话。

- 表格：时间、设备、操作（允许 / 拒绝 / 回答 / 发送消息 / 停止 / 连接 / 断开）、会话、详情（例如 `Bash · npm test`）。按「今天」「昨天」分组。
- 筛选：设备、操作类型。
- 保留 30 天。
- 空状态：「还没有远程操作。」

### 5.6 通用

- 开机时启动 Oarlo（开关）
- 在菜单栏显示（开关；关闭后只能从启动台打开）
- 端口（默认 7600，修改后已配对设备自动收到新线路）
- 语言（跟随系统 / 简体中文 / English）
- 更换所有凭证…：「所有设备都需要重新配对。」
- 卸载 Oarlo…：移除服务、插件和所有配对。

### 5.7 配对设备面板

从菜单栏「配对设备…」或设备页打开，是窗口上的一个面板（菜单栏打开时单独弹出这个小窗）：

- 标题「配对设备」，说明「在 iPhone 或 iPad 上打开 Oarlo，扫描二维码。」
- 二维码（白底黑码，暗色下也不反色）。
- 「或在设备上输入配对码」+ 6 位配对码 + 「9:41 后过期 · 只能用一次」，过期后自动换新码。
- 链接 + 「拷贝」。
- 「二维码包含 2 条线路：局域网、Tailscale」；连不上的线路写「隧道无法连接，未包含」。
- 设备配对成功后面板显示「Baran 的 iPhone 已配对」，2 秒后关闭。
- 按钮：「完成」。

### 5.8 首次使用

第一次打开时窗口显示分步引导，代替概览：

1. 启动 Oarlo 服务（自动完成，失败时说明原因）
2. 接入 agent：Claude Code 插件、ChatGPT 桌面版，可以跳过
3. 检查线路：列出发现的线路；只有局域网时提示「只在同一网络下能用。要在外面连这台主机，可以装 Tailscale 或添加隧道。」
4. 配对第一台设备：内嵌配对面板

每步完成打勾，可以「稍后设置」。全部完成后变成概览页。

## 6. 出问题时怎么说

| 情况 | 中文 | English |
| --- | --- | --- |
| 服务已关闭 | Oarlo 服务已关闭，设备无法连接这台主机。 | The Oarlo service is off. Devices can't reach this host. |
| 端口被占用 | 端口 7600 被其他程序占用。 | Port 7600 is in use by another app. |
| 服务意外退出 | Oarlo 服务意外退出。 | The Oarlo service stopped unexpectedly. |
| 隧道没有响应 | 隧道没有响应，检查 cloudflared 是否在运行。 | The tunnel isn't responding. Check that cloudflared is running. |
| 私有网络没开 | Tailscale 没有运行，在外面的设备连不上这台主机。 | Tailscale isn't running. Devices away from this network can't reach this host. |
| 只有局域网 | 只在同一网络下能用。 | Works only on the same network. |
| 插件安装失败 | 无法写入 ~/.claude/settings.json。 | Couldn't write ~/.claude/settings.json. |
| ChatGPT 暂时无法接入 | 过去 5 分钟内有 Codex 会话在运行，空闲后再试。 | A Codex session ran in the last 5 minutes. Try again when it's idle. |

## 7. 界面文案（中英对照）

| 位置 | 中文 | English |
| --- | --- | --- |
| 服务状态 | Oarlo 服务运行中 · 端口 7600 | Oarlo service running · Port 7600 |
| 服务开关 | Oarlo 服务 | Oarlo service |
| 启动服务 | 启动 | Start |
| 菜单项 | 配对设备… / 打开 Oarlo… / 退出 Oarlo | Pair device… / Open Oarlo… / Quit Oarlo |
| 没有设备在线 | 没有设备在线 | No devices online |
| 还有问题 | 还有 1 个问题 | 1 more issue |
| 首次使用提示 | 还差 2 步就能用手机连接这台主机 | 2 steps left to reach this host from your phone |
| 继续设置 | 继续设置 | Continue setup |
| 侧边栏 | 概览 / 设备 / 线路 / Agent / 活动 / 通用 | Overview / Devices / Routes / Agents / Activity / General |
| 概览结论 | 一切就绪 / 隧道无法连接，其他一切正常 | All set / The tunnel is down. Everything else works. |
| 设备状态 | 在线 · 局域网 · 10:42 起 / 离线 · 昨天 21:14 在线 | Online · Local network · since 10:42 / Offline · last seen yesterday 21:14 |
| 撤销 | 撤销… | Revoke… |
| 撤销确认 | 撤销 Baran 的 iPad？这台设备将无法再连接这台主机，需要重新配对才能使用。 | Revoke Baran's iPad? It won't be able to reach this host until it's paired again. |
| 撤销确认按钮 | 取消 / 撤销 | Cancel / Revoke |
| 设备空状态 | 还没有配对设备。用手机上的 Oarlo 扫码即可配对。 | No devices yet. Scan the code with Oarlo on your phone to pair. |
| 线路分组 | 自动发现 / 手动添加 | Discovered / Added |
| 线路状态 | 使用中 / 可用 / 无法连接 / 已停用 | In use / Available / Unreachable / Off |
| 添加线路 | 添加线路… | Add route… |
| 添加线路类型 | 隧道 / 公网 | Tunnel / Public address |
| 添加线路菜单 | 私有网络地址… / 隧道… / 公网地址… | Private network address… / Tunnel… / Public address… |
| 隧道方式 | 用 Cloudflare 账号登录（推荐）/ 我已经有隧道了 | Sign in with Cloudflare (recommended) / I already have a tunnel |
| 隧道授权 | 在浏览器里授权 Cloudflare。Oarlo 只申请隧道和 DNS 的编辑权限，只在这次设置时用。 | Authorize Cloudflare in your browser. Oarlo only asks to edit tunnels and DNS, and only uses it for this setup. |
| 隧道地址 | 设置隧道地址 / 域名 / 子域名 / 创建隧道 | Set tunnel address / Domain / Subdomain / Create tunnel |
| 隧道进度 | 创建隧道 / 添加 DNS 记录 / 启动 cloudflared，等待连通 | Create tunnel / Add DNS record / Start cloudflared and wait for it to connect |
| 已有隧道 | 隧道令牌（可选）/ 填了令牌，Oarlo 会替你运行 cloudflared；不填就只记录地址，隧道由你自己运行。 | Tunnel token (optional) / With a token, Oarlo runs cloudflared for you. Without one, Oarlo only saves the address and you run the tunnel. |
| 没有域名 | 这个 Cloudflare 账号里还没有域名。隧道需要一个托管在 Cloudflare 上的域名。没有域名的话，用 Tailscale 也能在外面连到这台主机。 / 去 Cloudflare 添加域名 / 改用 Tailscale | This Cloudflare account has no domains yet. A tunnel needs a domain on Cloudflare. Without one, Tailscale also lets you reach this host from anywhere. / Add a domain on Cloudflare / Use Tailscale instead |
| 接入 Tailscale | 接入 Tailscale / 这台电脑已经在用 Tailscale 或 Surge / 在 Oarlo 里登录 Tailscale / 用浏览器登录… / 手动填写地址… | Set up Tailscale / This Mac already uses Tailscale or Surge / Sign in to Tailscale in Oarlo / Sign in with browser… / Enter address manually… |
| 加密要求 | 隧道和公网地址必须使用加密连接（https）。 | Tunnels and public addresses must use an encrypted connection (https). |
| 线路说明 | 配对过的设备会自动收到新线路，不用重新配对。 | Paired devices get new routes automatically. No need to pair again. |
| 测试 / 添加 | 测试连接 / 添加 | Test connection / Add |
| 重新检测 | 重新检测 | Check again |
| Agent 汇总 | 3 个会话进行中 · 1 个请求在等待 | 3 sessions running · 1 request waiting |
| Claude Code 操作 | 安装插件 / 更新 / 卸载… | Install plugin / Update / Uninstall… |
| Codex 操作 | 连接… | Connect… |
| ChatGPT 确认 | 重新打开 ChatGPT？ChatGPT 会退出并重新打开，接入 Oarlo。自己退出再打开 ChatGPT 会取消接入。 | Reopen ChatGPT? ChatGPT quits and reopens connected to Oarlo. Quitting and reopening it yourself undoes this. |
| ChatGPT 确认按钮 | 取消 / 重新打开 | Cancel / Reopen |
| 活动操作 | 允许 / 拒绝 / 回答 / 发送消息 / 停止 / 连接 / 断开 | Allowed / Denied / Answered / Sent a message / Stopped / Connected / Disconnected |
| 活动分组 | 今天 / 昨天 | Today / Yesterday |
| 活动空状态 | 还没有远程操作。 | No remote activity yet. |
| 通用设置 | 开机时启动 / 在菜单栏显示 / 端口 / 语言 | Open at login / Show in menu bar / Port / Language |
| 语言选项 | 跟随系统 / 简体中文 / English | System / 简体中文 / English |
| 更换凭证 | 更换所有凭证…（所有设备都需要重新配对。） | Reset all credentials… (Every device will need to pair again.) |
| 卸载 | 卸载 Oarlo… | Uninstall Oarlo… |
| 配对面板 | 配对设备 / 在 iPhone 或 iPad 上打开 Oarlo，扫描二维码。 | Pair device / Open Oarlo on your iPhone or iPad and scan the code. |
| 配对码 | 或在设备上输入配对码 · 9:41 后过期 · 只能用一次 | Or enter this code on the device · Expires in 9:41 · One use only |
| 二维码线路 | 二维码包含 2 条线路：局域网、Tailscale | The code includes 2 routes: Local network, Tailscale |
| 配对成功 | Baran 的 iPhone 已配对 | Baran's iPhone is paired |
| 引导步骤 | 启动 Oarlo 服务 / 接入 agent / 检查线路 / 配对第一台设备 | Start the Oarlo service / Connect agents / Check routes / Pair your first device |
| 稍后设置 | 稍后设置 | Set up later |
| 弹窗服务状态 | Oarlo 服务已关闭 / Oarlo 服务出错 | Oarlo service off / Oarlo service error |
| 服务出错按钮 | 更换端口… / 重试 | Change port… / Try again |
| 菜单栏图标提示 | Oarlo · 服务已关闭 / 等待设备连接 / 1 台设备在线 / 隧道无法连接 | Oarlo · Service off / Waiting for devices / 1 device online / Tunnel unreachable |
| 设备配对时间 | 12月3日配对 | Paired Dec 3 |
| Agent 状态 | 未安装 / 安装中 / 已安装 / 有更新 / 安装失败 | Not installed / Installing / Installed / Update available / Install failed |
| Codex 状态 | 未安装 ChatGPT / 未连接 / 已连接 / 暂时无法连接 | ChatGPT not installed / Not connected / Connected / Can't connect right now |
| Codex 说明 | ChatGPT 桌面版 | ChatGPT desktop app |
| 拷贝 | 拷贝 | Copy |
| 二维码未含线路 | 隧道无法连接，未包含 | Tunnel unreachable, not included |
| 添加线路面板 | 添加线路 / 类型 / 地址 | Add route / Type / Address |
| 活动筛选 | 所有设备 / 所有操作 | All devices / All actions |
| 活动表头 | 时间 / 设备 / 操作 / 会话 / 详情 | Time / Device / Action / Session / Details |
| 活动保留 | 保留 30 天 | Kept for 30 days |
| 菜单栏开关说明 | 关闭后只能从启动台打开。 | When off, open Oarlo from Launchpad. |
| 端口说明 | 修改后，已配对的设备会自动收到新线路。 | Paired devices get the new route automatically. |
| 通用分组 | 凭证 / 卸载 | Credentials / Uninstall |
| 卸载说明 | 移除服务、插件和所有配对。 | Removes the service, plugins and all pairings. |
| 首次使用 | 设置 Oarlo / 第 3 步，共 4 步 / 继续 | Set up Oarlo / Step 3 of 4 / Continue |
| 线路原因 | 这台主机没有连接局域网。/ 公网地址没有响应。 | This host isn't on a local network. / The public address isn't responding. |

## 8. 命令行对照

| 桌面端 | 命令行 |
| --- | --- |
| 概览、服务状态 | `oarlo status` |
| 配对设备 | `oarlo pair` |
| 设备列表 / 撤销 | `oarlo devices` / `oarlo revoke <device>` |
| 添加 / 删除线路 | `oarlo route add <wss://url> [--public]` / `oarlo route rm <url>` |
| 用 Cloudflare 建隧道 | `oarlo tunnel setup`（打开浏览器授权）/ `oarlo tunnel add --token <token>` |
| 安装 Claude Code 插件 | `oarlo install` |
| 接入 ChatGPT 桌面版 | `oarlo codex-desktop` |
| 活动记录 | 待补：`oarlo activity`（服务需要记录设备操作） |
| 停用线路、改端口、更换凭证 | 待补 |

## 9. 视觉

- 跟 macOS「系统设置」一致：SF Pro（中文苹方），系统开关、按钮、分组表单，半透明侧边栏。代码和地址用 JetBrains Mono。
- 颜色只用 Oarlo · Color 的 token。红色只用于问题，绿色只用于「在线 / 可用」的小圆点。
- 二维码永远白底黑码。
- 先做 macOS。Windows 和 Linux 之后做：托盘菜单对应菜单栏弹窗，设置窗口沿用同一结构。

## 10. 不在 v1 里

对话记录、在桌面端回答请求、推送通知、官方中转、多主机统一管理（每台主机只管自己）、临时隧道（trycloudflare）。
