# hermes-conveyor

A Conveyor page for the Hermes desktop app. The sidebar gets a **Conveyor** row, and the page has one button per flow: refine, implement, open PR (main, dev, hom or all), review, address review, QA, hand-off, verify, estimate, check and notify.

![The Conveyor page in the Hermes desktop app](docs/screenshot.png)

Clicking a button sends `/conveyor <request>` to the focused chat. The `conveyor` skill runs the flow. The plugin only builds the request, so the flow rules live in one place: the skill.

## Requirements

- The Hermes desktop app.
- The `conveyor` skill installed in Hermes. The plugin does nothing without it. The skill is written for MedCof's Jira, Slack and GitHub setup, so other teams need their own version. The plugin itself is generic.

## Install

```bash
mkdir -p ~/.hermes/desktop-plugins/conveyor && curl -fsSL https://raw.githubusercontent.com/b-coimbra/hermes-plugins/main/hermes-conveyor/desktop/plugin.js -o ~/.hermes/desktop-plugins/conveyor/plugin.js
```

Then in the app press ⌘K and run **Reload desktop plugins**.

## Use

1. Open a chat. Flows run in the focused chat, so the plugin asks you to open one if none is focused.
2. Type a target: a Jira key (`POC-1203`), a PR URL, or a PR number. Helpers without a target (Check) need none.
3. Click the flow.

Write flows (PR, review, address review, move to code review, notify) keep the skill's own rules. One click sends the request; the skill still applies its gates.

## License

MIT. See [LICENSE](LICENSE).
