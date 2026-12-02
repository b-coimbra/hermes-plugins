# hermes-conveyor

A Conveyor page for the Hermes desktop app. The sidebar gets a **Conveyor** row, and the page has one button per flow: refine, implement, open PR (main, dev, hom or all), review, address review, QA, hand-off, verify, estimate, check and notify.

![The Conveyor page in the Hermes desktop app](docs/screenshot.png)

Clicking a button sends `/conveyor <request>` to the chat of the active tab. The `conveyor` skill runs the flow. The plugin only builds the request, so the flow rules live in one place: the skill.

## Requirements

- The Hermes desktop app.
- A Hermes skill that handles `/conveyor <request>`. The plugin does nothing without one. Write your own, or change the flow list to match a skill you already have.

## Install

```bash
mkdir -p ~/.hermes/desktop-plugins/conveyor && curl -fsSL https://raw.githubusercontent.com/b-coimbra/hermes-plugins/main/hermes-conveyor/desktop/plugin.js -o ~/.hermes/desktop-plugins/conveyor/plugin.js
```

Then in the app press ⌘K and run **Reload desktop plugins**.

## Use

1. Click **+ Tab**. Give it a ticket key (`ABC-123`), a PR URL, or a PR number.
2. Pick the type: **My work** offers every flow. **Teammate's PR (read-only)** offers only Review, Verify and Estimate, and the review asks the skill not to post comments. Whether the skill honours that is up to the skill.
3. Optionally give a working directory, such as a git worktree path. The tab's chat opens there, so two tabs in the same repo don't share a checkout.
4. The tab's chat is created when the tab is added, titled with the target. Each tab keeps its own chat.
5. Click a flow. The card and the tab pulse while that chat is busy.
6. Jump to a tab's chat with the chat icon on the tab, or **Open chat** in the tab header. Closing a tab keeps its chat.

Write flows (PR, review, address review, move to code review, notify) keep the skill's own rules. One click sends the request; the skill still applies its gates.

## Models per step

Each card has a gear icon. It opens the provider, model and reasoning level for that step. Leave them on "Chat's model" to use the chat's own model. The choice is saved in the plugin's storage and applies only to that step's requests, through `prompt.submit`'s `model_override`. The chat's model does not change.

## License

MIT. See [LICENSE](LICENSE).
