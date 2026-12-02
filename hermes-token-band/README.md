# hermes-token-band

A Token Optimizer band for the Hermes desktop app. It sits under the conversation and shows the session's quality grade, context fill, prompt-cache clock, and a one-line status with at most one button. It is a Hermes port of the band the Claude desktop app shows above the prompt, built for the [Token Optimizer](https://github.com/alexgreensh/token-optimizer) plugin by Alex Greenshpun.

![The band in the Hermes desktop app](docs/screenshot.png)

*The band under the chat in the Hermes desktop app: quality grade, context fill, cache clock, and the dashboard link.*

## What it shows

- **Clawd** and one sentence about the most urgent thing right now, for example "Quality slipped to C." or "Context is nearly full."
- **Quality grade** (S to F) with the score. Hover for the session time, tool calls, compactions and the biggest drag on quality.
- **Context fill** as a ring and a percentage, from the app's live usage for the chat you have open.
- **Cache clock**: a countdown while the prompt cache is warm, a dashed blue ring with "cold cache" once it lapses.
- **Clean up** (sends `/compress here` to the chat) and **Start fresh** (two clicks, sends `/new`) are always on the band. The one that matches the status sentence is drawn as the primary button. If no chat is open, the buttons are disabled.
- **Dashboard ↗** rebuilds the Token Optimizer dashboard and opens it in your browser.
- **×** closes the band. The **Token Optimizer** chip in the status bar brings it back. The choice is kept across restarts.

## Requirements

- Hermes Agent with the desktop app (`hermes desktop`).
- The **token-optimizer** plugin installed and enabled for the same Hermes profile. Its installer sets up the engine this band reads from. See its [Hermes install notes](https://github.com/alexgreensh/token-optimizer#hermes). This band does not work without it.

## Install

The band has two halves that install to different places: the backend to `~/.hermes/plugins/token-optimizer-band/` and the desktop half to `~/.hermes/desktop-plugins/token-optimizer-band/`.

```bash
# 1. Token Optimizer (skip if already installed)
git clone https://github.com/alexgreensh/token-optimizer.git ~/.claude/token-optimizer
python3 ~/.claude/token-optimizer/skills/token-optimizer/scripts/measure.py hermes-install --enable

# 2. This band
B=https://raw.githubusercontent.com/b-coimbra/hermes-plugins/main/hermes-token-band
mkdir -p ~/.hermes/plugins/token-optimizer-band/dashboard ~/.hermes/desktop-plugins/token-optimizer-band
for f in plugin.yaml __init__.py dashboard/manifest.json dashboard/plugin_api.py; do curl -fsSL "$B/$f" -o ~/.hermes/plugins/token-optimizer-band/$f; done
curl -fsSL "$B/desktop/plugin.js" -o ~/.hermes/desktop-plugins/token-optimizer-band/plugin.js
hermes plugins enable token-optimizer-band
```

Then in the app, press ⌘K and run **Reload desktop plugins**. Open a chat and the band docks under the conversation. If it does not show, check **Capabilities → Plugins**.

## Update and remove

Update by running the step 2 commands again, then reload the desktop plugins.

```bash
hermes plugins disable token-optimizer-band
rm -rf ~/.hermes/plugins/token-optimizer-band ~/.hermes/desktop-plugins/token-optimizer-band
```

## Settings

There are no settings files. The band reads its numbers from:

- the Token Optimizer engine and its state in your Hermes home (`~/.hermes/plugins/token-optimizer`),
- the live usage that the desktop app streams for the focused chat.

The cache lifetime defaults to 1 hour for Claude subscription providers and 5 minutes for API providers. It uses the lifetime the session measured when it has one.

## Scope

Not included yet:

- **Keep warm** (a manual cache refresh).
- The 30-day savings line from Token Optimizer.
- Clawd's animated poses. The band draws one still frame, shaped by the session's mood.

## How it is put together

```
plugin.yaml                  manifest (backend plugin)
__init__.py                  dashboard-only plugin; routes live in dashboard/
dashboard/manifest.json      mounts dashboard/plugin_api.py at /api/plugins/token-optimizer-band/
dashboard/plugin_api.py      GET /status (quality, context, cache), POST /dashboard
desktop/plugin.js            the band and the status-bar toggle (desktop app SDK)
```

`/status` reads the session row from `state.db` and scores it with the Token Optimizer engine's `compute_quality_score`. The desktop half is a single file with no build step.

## Credits

The band's design and the Clawd mascot come from the Claude desktop app's Token Optimizer band, by Alex Greenshpun ([token-optimizer](https://github.com/alexgreensh/token-optimizer)). This project is an independent port for Hermes and is not affiliated with that project or with Nous Research.

## License

MIT. See [LICENSE](LICENSE). The Token Optimizer plugin this band reads from is licensed separately by its author.
