# hermes-claude-usage-statusbar

A Hermes desktop plugin that puts your Claude plan usage in the status bar.

The chip is a small ring, like Claude's own usage indicator. It fills clockwise with the limit closest to full (the 5-hour or weekly limit, whichever is higher). The ring is blue below 70% used, then shifts from yellow at 70% to red at 100%. Click it to open a panel laid out like Claude's "Plan usage limits": one row per limit, with the reset time and a progress bar.

![Status bar chip and the usage panel](docs/usage-panel.png)

The "Extra usage" line appears only when the gateway reports it.

## Requirements

- The Hermes desktop app (it loads desktop plugins; the CLI alone does not).
- A Claude subscription, signed in through Claude Code, with the `claude-subscription-directsdk-experimental` provider. The chip only appears for a route whose provider reports plan limits.

## Install

This is a desktop-only plugin: one file, no backend.

```bash
mkdir -p ~/.hermes/desktop-plugins/hermes-claude-usage-statusbar && curl -fsSL https://raw.githubusercontent.com/b-coimbra/hermes-plugins/main/hermes-claude-usage-statusbar/plugin.js -o ~/.hermes/desktop-plugins/hermes-claude-usage-statusbar/plugin.js
```

Then in the app, press ⌘K and run **Reload desktop plugins**. The chip appears at the right of the status bar once a chat with a Claude route is focused.

For a named profile, use `~/.hermes/profiles/<name>/desktop-plugins/...` instead.

To update, run the same `curl` command again and reload the plugins.

## How it works

- Reads the focused chat's account usage through the gateway RPC `session.account_usage`. This is the same data `/usage` shows in the classic CLI.
- Polls every 5 minutes. Each poll runs a short Claude Code probe that sends no model request. Clicking the chip refetches, and so does opening the panel.
- Percentages are the used share, matching Claude's own bars. Reset times come from the timestamp the gateway returns, shown as local clock time.

## Caveats

- `session.account_usage` and the line format it returns are internal to Hermes, not a stable public API. If an update changes them, the chip hides itself rather than showing wrong numbers.
- Only the 5-hour session and weekly limits are shown. Per-model limits and extra-usage spend are not.
- Not affiliated with Anthropic or Nous Research.

## Development

It is a single plain ES module, loaded uncompiled. Only `@hermes/plugin-sdk`, `react` and `react/jsx-runtime` may be imported. Write UI with `jsx()` calls, not JSX syntax. Edit the file and run **Reload desktop plugins**; changes hot-reload.

## License

MIT. See [LICENSE](LICENSE).
