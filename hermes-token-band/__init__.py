"""Token Optimizer band: a dashboard-only plugin. Its routes live in dashboard/plugin_api.py."""


def register(ctx) -> None:  # noqa: ARG001 — nothing to register for a dashboard-only plugin
    return None
