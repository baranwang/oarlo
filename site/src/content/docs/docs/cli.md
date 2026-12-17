---
title: 命令行参考
description: 供已经在终端使用 Oarlo 的人查命令。使用桌面应用和手机配对不需要这些命令。
sidebar:
  order: 5
---

如果你使用桌面应用，请看[快速开始](/docs/)。下文假设主机上的终端已经可以运行 `oarlo`。尖括号里的内容要替换为实际值，方括号表示可选参数。

## 启动和检查

```bash
oarlo daemon
```

没有运行桌面端时，在单独的终端保持服务运行。其他命令在第二个终端执行。

- `oarlo status`：连接设备数、Codex 连接状态和会话概况。
- `oarlo service on` / `oarlo service off`：允许连接或断开并拒绝设备。不会卸载程序。
- `oarlo port <number>`：切换服务端口，默认 `7600`。如果有隧道，同步修改隧道目标。
- `oarlo watch`：持续输出每行一个 JSON 事件。按 Ctrl+C 退出监听。

## 设备和活动

- `oarlo pair`：显示二维码、链接和配对码。
- `oarlo devices`：列出配对设备。
- `oarlo activity [--device <id>]`：查看最近 30 天的设备活动。
- `oarlo revoke <device>`：撤销一个设备，可使用唯一 ID 前缀。
- `oarlo reset-credentials`：撤销所有设备，之后需要全部重新配对。

## 会话和请求

`oarlo sessions` 显示会话 ID，`oarlo pending` 显示待处理请求 ID。两者不能混用。

- `oarlo history <session> [n]`：查看最近的会话记录，默认 50 条。
- `oarlo send <session> "消息"`：把消息发给会话。使用 `oarlo send --queue <session> "消息"` 等当前一轮完成后再发送。
- `oarlo stop <session>`：停止当前一轮。会话 ID 可以使用唯一前缀。
- `oarlo answer <id> allow`：确认权限或批准计划。先核对请求内容。
- `oarlo answer <id> deny [reason]`：拒绝请求，可附理由。
- `oarlo answer <id> pick "问题=选项"`：回答问题。多选标签以逗号分隔，多道题分别传入参数。

## 线路和隧道

- `oarlo routes`：按尝试顺序列出线路及状态。
- `oarlo route add <url> [--public]`：手动登记线路。公网和隧道使用 `wss://`。
- `oarlo route off <url>` / `oarlo route on <url>`：停用或启用线路。
- `oarlo route rm <url>`：移除手动添加的线路。
- `oarlo tunnel setup`：使用 API 令牌配置 Cloudflare Tunnel。
- `oarlo tunnel add --url <https://host>`：连接已有隧道，由你运行 `cloudflared`。使用 `--token <token>` 则由 Oarlo 运行它，注意令牌可能留在终端历史里。
- `oarlo tunnel check` / `oarlo tunnel rm`：检查隧道或移除本地配置。

## 插件和本地数据

- `oarlo install [--config-dir <dir>] [--from <source>]`：安装 Claude Code 插件，可指定配置目录和插件市场来源。
- `oarlo uninstall [--config-dir <dir>]`：移除插件和命令行链接，不是撤销设备。
- `oarlo codex-desktop`：在 macOS 上重启 ChatGPT 以连接共享服务，先看[接入限制](/docs/agents/)。

服务默认把主机身份、配对凭证、线路和会话状态放在 `~/.oarlo`。设置 `OARLO_HOME` 可更改路径，服务和调用它的 CLI 要使用同一目录。不要共享 `devices.json` 或整个目录。
