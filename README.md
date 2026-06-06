# Fly Keep-Alive

A tiny VS Code extension that keeps a [Fly.io](https://fly.io) scale-to-zero dev box
warm while you work, so you don't have to babysit a browser tab.

## Summary

This repo is a single-purpose VS Code extension plus the CI to build and release it.

- **Problem it solves:** the `alec-devbox` Fly.io machine scales to zero whenever the
  Fly proxy sees no inbound traffic. The dev connection (VS Code Remote-SSH over
  Tailscale) is mesh/egress traffic that bypasses the proxy, so Fly can't see it and
  reaps the box mid-session.
- **What it does:** from your laptop, it pings the box's public `*.fly.dev` URL on a
  timer. That request loops back in through the Fly proxy, which both **wakes the box
  when you open VS Code** and **keeps it warm while you work**. When you go idle it
  stops, letting the box scale back to zero.
- **How it's wired:** it runs in the *local* extension host (`"extensionKind": ["ui"]`)
  so the ping originates on the correct side of the proxy. Cadence, idle timeout, target
  URL, and on/off are all settings.
- **Also in the repo:** GitHub Actions to build the `.vsix` as a downloadable artifact
  (`build.yml`) and to publish it on a tagged GitHub Release (`release.yml`).

## Why it exists

The `alec-devbox` Fly app scales to zero when the **Fly proxy** sees no inbound
traffic. The dev connection — VS Code **Remote-SSH over Tailscale** — rides the Tailscale
mesh, not the Fly proxy, so the proxy never counts it and the box gets reaped under you.
The only thing keeping it alive was code-server (`:8080`) being open in a browser.

This extension replaces that chore: from your **laptop's** extension host it pings the
box's public `*.fly.dev` URL on a timer. The request loops back in through the Fly
proxy, resetting the autostop idle clock. When you stop working, it stops pinging and
the box scales to zero on its own.

## The one critical detail

`package.json` sets:

```json
"extensionKind": ["ui"]
```

This forces the extension to run on your **local** machine, not on the remote box.
Without it, VS Code would run the extension in the remote extension host (on the box,
the wrong side of the proxy) and the ping would do nothing.

## Behavior

- Pings once when VS Code finishes starting, then every `pingIntervalSeconds` (default 60s).
- Any HTTP response counts as "warm" — including code-server's `302` to its login page.
- After `idleTimeoutMinutes` (default 15) with no window focus or editor activity, it
  pauses pinging so the box can sleep. Focus or typing resumes it.
- Status bar item shows state: `Fly: warm` / `Fly: idle` / `Fly: off` / error. Click to
  ping now.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `flyKeepAlive.enabled` | `true` | Master on/off. |
| `flyKeepAlive.url` | `https://alec-devbox.fly.dev/` | Public URL to ping (must be the `*.fly.dev` host). |
| `flyKeepAlive.pingIntervalSeconds` | `60` | Ping cadence while active. |
| `flyKeepAlive.idleTimeoutMinutes` | `15` | Pause after this much inactivity (`0` = never pause). |

## Commands

- **Fly Keep-Alive: Ping now**
- **Fly Keep-Alive: Toggle on/off**

## Install

### From the latest release (recommended)

Grab `fly-keepalive-<version>.vsix` from the
[**latest release**](https://github.com/<owner>/<repo>/releases/latest), then install it
in your **local** VS Code:

```bash
code --install-extension fly-keepalive-<version>.vsix
```

Or: Command Palette → **Extensions: Install from VSIX…** → pick the file.

> Replace `<owner>/<repo>` with this repo's GitHub path once it's pushed. Releases are
> produced by `.github/workflows/release.yml` when you push a `v*` tag.

### Build from source

The extension is plain JavaScript — no compile step.

```bash
# from this folder
npm install
npm run package      # produces fly-keepalive-0.1.0.vsix
```

Then install the `.vsix` in your **local** VS Code:

- Command Palette → **Extensions: Install from VSIX…** → pick the file, **or**
- `code --install-extension fly-keepalive-0.1.0.vsix`

> Install it in the local VS Code, not "on the remote" — because it's a `ui` extension
> it must live on your laptop to keep the box alive.

### Quick test without packaging

Open this folder in VS Code and press **F5** to launch an Extension Development Host,
then watch the status bar item and your Fly logs (`fly logs -a alec-devbox`).

## Waking back up

Opening VS Code wakes the box: the extension's startup ping is inbound Fly-proxy
traffic, which autostarts the machine. The box's boot script (`/usr/local/bin/entrypoint.sh`)
brings Tailscale SSH and code-server back automatically, and the VS Code server respawns
on connect — so Remote-SSH reattaches on its own once the box is up. Expect a ~10–30s
wait while it boots and Tailscale comes online; the first connect attempt may time out
once and need a retry, but the box is already warming by then.
