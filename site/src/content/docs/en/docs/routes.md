---
title: Remote access
description: If your computer goes offline when you leave home, connect both devices to the same private network and test over cellular.
sidebar:
  order: 3
---

## At home

If your phone and computer stay on the same trusted Wi-Fi, you usually don’t need extra setup. A route is how your phone reaches your computer. A local route only works on that network.

> Pair on a trusted network. Don’t expose the Oarlo port on your computer directly to the internet.

## Away from home

If you don’t have your own domain, try [Tailscale](https://tailscale.com/download). It lets your devices reach each other even when they’re on different networks.

1. Install and open Tailscale on your computer and phone. Sign in with the same account and check that both devices are connected.
2. On your computer, open **Routes** in Oarlo and look for a Tailscale address. If you already use WireGuard or ZeroTier, you can choose **Add route… → Private network…** and enter your computer’s address on that network.
3. While your phone is still on home Wi-Fi, open Oarlo so it receives the new route. You don’t need to scan the code again.

## Test before you leave

Turn off Wi-Fi on your phone, keeping cellular data and Tailscale on. Return to Oarlo, open **Hosts**, select your computer and tap **Test connection**. Once it shows **Online**, open a session and check that you can receive messages.

If it stays offline, make sure your computer is awake and Tailscale is connected on both devices. See [Troubleshooting](/en/docs/troubleshooting/).

## If you have your own domain or tunnel

Skip this if your private network is working. In Oarlo on your computer, open **Routes → Add route… → Public address…**.

- **Existing encrypted address**: select **An address I have**, enter the HTTPS address pointing to Oarlo on your computer and click **Add**. If you only enter the address, you need to keep the tunnel running yourself.
- **New Cloudflare tunnel**: you’ll need a domain on Cloudflare and `cloudflared` installed on your computer. Select **Sign in with Cloudflare**. Follow the browser prompts to create an API token. Return to Oarlo, choose a domain and subdomain and click **Create tunnel**. Never share your token.

Test again over cellular. Routes only provide a connection. To block a phone from accessing your computer, [revoke the device](/en/docs/pairing/).
