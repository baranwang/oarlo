# 名词表 Glossary

Oarlo 的界面、文档、代码注释都用这一套词。英文列是界面上的英文写法。

## 两端

| 中文 | 英文界面 | 含义 | 不要用 |
| --- | --- | --- | --- |
| 主机 | Host | 运行 Oarlo 服务和 agent 的机器：笔记本、台式机、云服务器、虚拟机、开发容器都算 | 电脑、服务器、主控设备、环境、工作区 |
| 设备 | Device | 被授权连接主机的手机或平板 | 客户端、终端 |
| 本设备 | This device | 正在用的这台手机或平板 | 本机 |
| Oarlo 服务 | Oarlo service | 主机上的后台进程，负责连接 agent 和设备（代码里叫 bridge） | 桥接、守护进程 |

在手机上管理主机的页面叫「主机」，在主机上管理设备的页面叫「设备」。

## 连接

| 中文 | 英文界面 | 含义 | 不要用 |
| --- | --- | --- | --- |
| 线路 | Route | 从设备到主机的一条具体的路，例如「Tailscale · 100.82.14.7」 | 地址、通道、连接方式 |
| 线路类型 | Route type | 线路分为四类：局域网、私有网络、隧道、公网 | |
| 局域网 | Local network | 设备和主机在同一个网络里 | 内网 |
| 私有网络 | Private network | Tailscale、WireGuard、ZeroTier、Cloudflare WARP 这类组网 | VPN |
| 隧道 | Tunnel | 通过一个 https 地址把主机暴露出来，例如 Cloudflare Tunnel | 穿透 |
| 公网 | Public address | 有公网 IP 或域名的主机 | 外网 |
| 使用中 | In use | 设备当前正走的那条线路 | 当前连接 |
| 在线 / 连接中 / 离线 | Online / Connecting / Offline | 设备和主机之间的连接状态 | 已连接、断开 |

## 信任

| 中文 | 英文界面 | 含义 | 不要用 |
| --- | --- | --- | --- |
| 配对 | Pair | 设备和主机第一次互相确认身份，之后设备能连这台主机 | 绑定、登录、授权 |
| 配对码 | Pairing code | 主机给出的一次性短码，用于手动添加主机 | 验证码、token |
| 移除 | Remove | 设备一侧：不再连接某台主机 | 取消配对、忘记、解绑 |
| 撤销 | Revoke | 主机一侧：收回某台设备的授权 | 删除设备、踢出 |

## Agent 和会话

| 中文 | 英文界面 | 含义 | 不要用 |
| --- | --- | --- | --- |
| Agent | Agent | Claude Code、Codex 这类编码助手 | 智能体、机器人、AI |
| 会话 | Session | 一个 agent 在某个项目里的一段对话 | 线程、对话、任务 |
| 项目 | Project | 会话所在的文件夹，显示为 `~/work/app` | 目录、工作区、仓库 |
| 请求 | Request | agent 停下来等人决定的事 | 中断、弹窗 |
| 权限 | Permission | 请求的一种：允许 agent 运行命令、改文件、访问网页 | 审批 |
| 问题 | Question | 请求的一种：agent 让你选一个答案或自己写 | 提问 |
| 计划 | Plan | 请求的一种：agent 给出计划，等你批准或让它继续想 | 方案 |
| 待处理 | Needs you | 有请求在等人回答的会话状态 | 等待中、阻塞 |
| 运行中 | Working | agent 正在工作 | 忙碌、执行中 |
| 空闲 | Idle | 会话还在，agent 没在工作 | 闲置 |
| 已结束 | Ended | 会话在主机上结束了 | 关闭 |

## 界面里的写法示例

- 首页分组标题：「MacBook Pro · 在线 · 局域网」
- 待处理卡片：「MacBook Pro · Fix the login bug · 权限：运行命令」
- 聊天页副标题：「MacBook Pro · ~/work/app」
- 主机详情的线路：「局域网（使用中）」「Tailscale（可连接）」「oarlo.example.com（无法连接）」
- 主机端设备页：「iPhone 17 Pro · 10:42 起在线 · 撤销」
