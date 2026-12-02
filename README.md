# hermes-plugins

Plugins for the [Hermes Agent](https://hermes-agent.nousresearch.com) desktop app. Each plugin lives in its own folder with its own README, screenshot and install command. Install only the ones you want.

| Plugin | What it does | Needs |
| --- | --- | --- |
| [hermes-claude-usage-statusbar](#hermes-claude-usage-statusbar) | Claude plan usage ring in the status bar, with a usage panel | Claude subscription via Claude Code |
| [hermes-token-band](#hermes-token-band) | Token Optimizer band under the chat: quality grade, context fill, cache clock | The `token-optimizer` plugin |
| [hermes-conveyor](#hermes-conveyor) | Conveyor page in the sidebar: one tab per ticket or PR, each with its own chat | A skill that handles `/conveyor <request>` |

Desktop plugins load from `~/.hermes/desktop-plugins/<id>/`. After installing one, press ⌘K in the app and run **Reload desktop plugins**.

## hermes-claude-usage-statusbar

![Status bar chip and the usage panel](hermes-claude-usage-statusbar/docs/usage-panel.png)

A ring in the status bar that fills with the Claude limit closest to full. Click it for the 5-hour and weekly limits, with reset times.

```bash
mkdir -p ~/.hermes/desktop-plugins/hermes-claude-usage-statusbar && curl -fsSL https://raw.githubusercontent.com/b-coimbra/hermes-plugins/main/hermes-claude-usage-statusbar/plugin.js -o ~/.hermes/desktop-plugins/hermes-claude-usage-statusbar/plugin.js
```

[Full README](hermes-claude-usage-statusbar/README.md)

## hermes-token-band

![The band in the Hermes desktop app](hermes-token-band/docs/screenshot.png)

A band under the conversation showing the session's quality grade, context fill, prompt-cache clock, and one status line with at most one button. Requires the `token-optimizer` plugin, which the band reads from.

```bash
curl -fsSL https://raw.githubusercontent.com/b-coimbra/hermes-plugins/main/hermes-token-band/install.sh | bash
```

[Full README](hermes-token-band/README.md)

## hermes-conveyor

![The Conveyor page in the Hermes desktop app](hermes-conveyor/docs/screenshot.png)

A Conveyor page in the sidebar with one button per flow (refine, implement, open PR, review, QA, hand-off, verify, estimate, notify). Each tab has its own chat, and each click sends `/conveyor <request>` to that chat. Needs a skill that handles that command; the flow list is plain data at the top of `plugin.js`.

```bash
mkdir -p ~/.hermes/desktop-plugins/conveyor && curl -fsSL https://raw.githubusercontent.com/b-coimbra/hermes-plugins/main/hermes-conveyor/desktop/plugin.js -o ~/.hermes/desktop-plugins/conveyor/plugin.js
```

[Full README](hermes-conveyor/README.md)

## License

MIT. See [LICENSE](LICENSE). Each plugin folder also has a copy of the license.
