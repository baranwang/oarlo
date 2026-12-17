---
title: Privacy policy
description: Oarlo collects no data about you. This page says where data lives, where it goes and who can see it.
sidebar:
  order: 9
---

Effective 18 December 2026. Oarlo is made by BARANWANG LTD.

**In short: BARANWANG LTD runs no servers for Oarlo and collects, sells and shares none of your data.** Oarlo has no accounts, no ads and no analytics.

## Where data lives

- **On your phone**: the names of your paired computers, their routes, the pairing credentials and this phone's name stay on the phone.
- **On your computer**: the list of paired devices, the routes and an activity log (who allowed, denied or sent what, and when) are kept in the `~/.oarlo` folder. You can revoke a device in Oarlo at any time, or delete the folder.
- **Conversations**: the Claude Code and Codex messages you read and send on your phone come from your own computer and go straight to your phone over the route you chose. Oarlo does not handle them and keeps no copy.

## Where data goes

- **Between your computer and your phone**: over the routes you set up: the same local network, your own private network (such as Tailscale, ZeroTier or Surge Ponte), or a public address. If you have Oarlo create a Cloudflare tunnel, traffic passes through a tunnel in your own Cloudflare account, under Cloudflare's privacy policy.
- **Checking for updates**: Oarlo asks GitHub for the manifest of a newer version. GitHub can see the IP address of the request, under GitHub's privacy policy. Updates are digitally signed, and only what we signed is run.
- **The assistants themselves**: Claude Code and Codex send your content to their own providers. That is outside Oarlo and under their policies.

## Permissions

- **Camera**: used on the phone to scan the pairing QR code your computer shows. The image is processed on the device and is neither saved nor uploaded.
- **Local network**: used to reach a computer on the same network.

## Children

Oarlo is made for developers, not for children, and we do not knowingly collect information from children.

## Changes and contact

If this policy changes, this page and its date will be updated. Questions: hi@baran.wang.
