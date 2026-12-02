# hermes-conveyor

A Conveyor page for the Hermes desktop app. The sidebar gets a **Conveyor** row, and the page has one button per flow: refine, implement, open PR (main, dev, hom or all), review, address review, QA, hand-off, verify, estimate, check and notify.

Clicking a button sends `/conveyor <request>` to the focused chat. The `conveyor` skill runs the flow. The plugin only builds the request, so the flow rules live in one place: the skill.

## Requirements

- The Hermes desktop app.
- A Hermes skill that handles `/conveyor <request>`. The plugin does nothing without one. Write your own, or change the flow list to match a skill you already have.

## Install

```bash
mkdir -p ~/.hermes/desktop-plugins/conveyor && curl -fsSL https://raw.githubusercontent.com/b-coimbra/hermes-plugins/main/hermes-conveyor/desktop/plugin.js -o ~/.hermes/desktop-plugins/conveyor/plugin.js
```

Then in the app press ⌘K and run **Reload desktop plugins**.

## Use

1. Open a chat. Flows run in the focused chat, so the plugin asks you to open one if none is focused.
2. Type a target: a ticket key (`ABC-123`), a PR URL, or a PR number. Helpers without a target (Check) need none.
3. Click the flow.

Write flows (PR, review, address review, move to code review, notify) keep the skill's own rules. One click sends the request; the skill still applies its gates.

## Models per step

Each card has a gear icon. It opens the provider, model and reasoning level for that step. Leave them on "Chat's model" to use the chat's own model. The choice is saved in the plugin's storage and applies only to that step's requests, through `prompt.submit`'s `model_override`. The chat's model does not change.

## License

MIT. See [LICENSE](LICENSE).
