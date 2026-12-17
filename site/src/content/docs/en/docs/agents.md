---
title: Connect an assistant
description: Set up only the assistant you use. It keeps working on your computer while you follow the same session on your phone.
sidebar:
  order: 1
---

Click Oarlo in the Mac menu bar, choose **Open Oarlo…** and select **Agents** in the sidebar. During initial setup, use the **Connect agents** step instead.

## Claude Code

1. Click **Install plugin** next to Claude Code. Skip this if it already says **Installed**.
2. Once installation finishes, start a new session in the Code tab of the Claude desktop app and send a message.
3. Open Oarlo on your phone. Find your computer and open the session you just started.

Existing sessions won’t load the newly installed plugin immediately. **Try a new session first.** You don’t need to pair your phone again.

If you see **Install failed**, make sure Claude Code and its command-line tool are available on the computer, then click **Try again**. The plugin installer needs the tool. Having the Claude desktop app alone may not be enough.

## Codex in the ChatGPT desktop app

This option is currently for Mac only. It requires the ChatGPT desktop app and the Codex command-line tool.

1. Save your work and wait for any active Codex tasks to finish.
2. In Oarlo’s **Agents** page, find Codex with the **ChatGPT desktop app** label and click **Connect…**.
3. Choose **Reopen** when asked to reopen ChatGPT. Wait for **Connected**, then open a Codex session in ChatGPT.

If a task ran in the last five minutes, the connection button may be unavailable. Wait and try again. Quitting ChatGPT and opening it yourself undoes the connection. Use **Connect…** again when needed.

## If you already use Codex in a terminal

Under **Agents**, find Codex CLI and click **Copy**. Paste and run that command in the terminal where you normally use Codex. Work in the session it opens. Other sessions started independently may not appear on your phone.

## Respond from your phone

Look under **Needs you** for requests. Check the host, project and action before approving or denying. You can also respond on your computer. The other device will show the result.

If you’re connected but can’t find a session, see [Troubleshooting](/en/docs/troubleshooting/).
