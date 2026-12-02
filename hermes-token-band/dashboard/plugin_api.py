"""Backend for the Token Optimizer band (Hermes desktop port of the Claude band).

Mounted at /api/plugins/token-optimizer-band/.

  GET  /status?session_id=...&context_tokens=...&context_window=...
       Quality grade, context fill, cache clock and the one-line sentence for
       one Hermes session. Context numbers come from the desktop app's live
       usage when the caller has them; otherwise they are estimated from the
       session's last recorded request.
  POST /dashboard   {"session_id": "..."}   Starts `measure.py dashboard`.

Scoring, cache timing and the dashboard all come from the token-optimizer
plugin that is already installed in this Hermes home (its state reader, its
quality scorer and measure.py). Nothing here writes to Hermes state.
"""

from __future__ import annotations

import importlib.util
import json
import os
import sqlite3
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, Query

router = APIRouter()

DASHBOARD_PORT = 24844
CACHE_WARNING_S = 300
_TO_CACHE: dict[str, Any] | None = None


# ---------------------------------------------------------------------------
# Locating the token-optimizer plugin and its engine
# ---------------------------------------------------------------------------

def _hermes_home() -> Path:
    try:
        from hermes_constants import get_hermes_home  # noqa: PLC0415

        return Path(get_hermes_home())
    except Exception:
        env = os.environ.get("HERMES_HOME")
        return Path(env) if env else Path.home() / ".hermes"


def _load_token_optimizer() -> dict[str, Any]:
    """Import the installed token-optimizer plugin's state reader and scorer."""
    global _TO_CACHE
    if _TO_CACHE is not None:
        return _TO_CACHE
    plugin_dir = _hermes_home() / "plugins" / "token-optimizer"
    pointer = plugin_dir / "measure-path"
    if not pointer.is_file():
        raise RuntimeError("Token Optimizer is not installed for this Hermes home")
    measure_py = Path(pointer.read_text(encoding="utf-8").strip())
    if not measure_py.is_file():
        raise RuntimeError(f"Token Optimizer engine missing at {measure_py}")
    for path in (str(measure_py.parent), str(plugin_dir)):
        if path not in sys.path:
            sys.path.insert(0, path)
    import hermes_session  # noqa: PLC0415
    import hermes_state  # noqa: PLC0415

    _TO_CACHE = {
        "state": hermes_state,
        "session": hermes_session,
        "measure_py": measure_py,
        "home": str(_hermes_home()),
    }
    return _TO_CACHE


def _json(value: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        return value
    if isinstance(value, str) and value.strip():
        try:
            parsed = json.loads(value)
            return parsed if isinstance(parsed, dict) else {}
        except ValueError:
            return {}
    return {}


def _num(value: Any) -> float | None:
    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------------------
# Session facts
# ---------------------------------------------------------------------------

def _state_db(home: str) -> Path:
    return Path(home) / "state.db"


def _latest_session_id(home: str) -> str:
    db = _state_db(home)
    if not db.is_file():
        return ""
    try:
        with sqlite3.connect(f"file:{db}?mode=ro", uri=True) as conn:
            row = conn.execute(
                "SELECT id FROM sessions ORDER BY started_at DESC LIMIT 1"
            ).fetchone()
            return str(row[0]) if row else ""
    except sqlite3.Error:
        return ""


def _session_row(home: str, session_id: str) -> dict[str, Any]:
    """The sessions row, read directly: the state reader's column list omits prompt_cache_clock."""
    db = _state_db(home)
    if not db.is_file():
        return {}
    try:
        with sqlite3.connect(f"file:{db}?mode=ro", uri=True) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute("SELECT * FROM sessions WHERE id = ? LIMIT 1", (session_id,)).fetchone()
            return dict(row) if row else {}
    except sqlite3.Error:
        return {}


def _last_assistant_ts(home: str, session_id: str) -> float | None:
    db = _state_db(home)
    try:
        with sqlite3.connect(f"file:{db}?mode=ro", uri=True) as conn:
            row = conn.execute(
                "SELECT MAX(timestamp) FROM messages WHERE session_id = ? AND role = 'assistant'",
                (session_id,),
            ).fetchone()
            return _num(row[0]) if row else None
    except sqlite3.Error:
        return None


def _plan_lifetime(provider: str) -> int:
    """Cache lifetime in seconds: 1 hour on Claude plans, 5 minutes on the API."""
    return 3600 if "subscription" in (provider or "").lower() else 300


def _cache_view(row: dict[str, Any], home: str, session_id: str, now: float) -> dict[str, Any]:
    clock = _json(row.get("prompt_cache_clock"))
    route = clock.get("route")
    provider = str(route[0]) if isinstance(route, list) and route else ""
    provider = provider or str(row.get("billing_provider") or "")
    expires = _num(clock.get("guaranteed_until")) or _num(clock.get("estimated_until"))
    measured = expires is not None
    if measured:
        tier = str(clock.get("tier") or "").lower()
        if tier in ("1h", "1hr", "60m"):
            lifetime = 3600
        elif tier in ("5m", "5min"):
            lifetime = 300
        else:
            lifetime = _plan_lifetime(provider)
    else:
        lifetime = _plan_lifetime(provider)
        last = _last_assistant_ts(home, session_id)
        expires = last + lifetime if last else None
    tokens_at_stake = None
    read = _num(clock.get("read_tokens"))
    if read:
        tokens_at_stake = int(read)
    if expires is None:
        return {"state": "unknown", "secondsLeft": None, "lifetime": lifetime,
                "measured": False, "tokensAtStake": tokens_at_stake}
    left = expires - now
    if left <= 0:
        state = "cold"
    elif left <= CACHE_WARNING_S:
        state = "warning"
    else:
        state = "warm"
    return {"state": state, "secondsLeft": int(left), "lifetime": lifetime,
            "measured": measured, "tokensAtStake": tokens_at_stake}


def _context_window(to: dict[str, Any], model: str, requested: int | None) -> int:
    if requested and requested > 0:
        return requested
    try:
        return int(to["session"].context_window_for_model(model or ""))
    except Exception:
        return 200_000


def _sentence(grade: str, context_pct: float | None, cache: dict[str, Any]) -> tuple[str, str | None]:
    """The one line the band leads with, and the one button it offers (if any)."""
    if context_pct is not None and context_pct >= 95:
        return "Context is full. Start fresh, or clean up.", "fresh"
    if context_pct is not None and context_pct >= 85:
        return "Context is nearly full. Clean up now, or start fresh.", "cleanup"
    if grade in ("D", "F"):
        return f"Quality dropped to {grade}. Clean up or start fresh.", "cleanup"
    if cache.get("state") == "cold" and (cache.get("tokensAtStake") or 0) > 0:
        return "Cache went cold. Your next message re-reads the whole context at full price.", None
    if grade in ("C",):
        return f"Quality slipped to {grade}.", None
    return "All clear.", None


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@router.get("/status")
def status(
    session_id: str = Query(default=""),
    context_tokens: int | None = Query(default=None),
    context_window: int | None = Query(default=None),
) -> dict[str, Any]:
    try:
        to = _load_token_optimizer()
    except Exception as exc:
        return {"ok": False, "error": str(exc)}

    home = to["home"]
    sid = session_id.strip() or _latest_session_id(home)
    if not sid:
        return {"ok": False, "error": "No Hermes session yet"}

    row = _session_row(home, sid)
    if not row:
        return {"ok": False, "error": f"Session {sid} not found"}

    model = str(row.get("model") or "")
    clock = _json(row.get("prompt_cache_clock"))
    cache_read = int(_num(row.get("cache_read_tokens")) or 0)
    cache_write = int(_num(row.get("cache_write_tokens")) or 0)
    input_tokens = int(_num(row.get("input_tokens")) or 0)
    output_tokens = int(_num(row.get("output_tokens")) or 0)
    window = _context_window(to, model, context_window)

    # Live context from the app wins; otherwise the last request's prompt size.
    live = context_tokens if context_tokens and context_tokens > 0 else None
    if live is None:
        last_prompt = (_num(clock.get("read_tokens")) or 0) + (_num(clock.get("write_tokens")) or 0)
        live = int(last_prompt) if last_prompt else None

    total_prompt = input_tokens + cache_read + cache_write
    score = to["session"].compute_quality_score(
        input_tokens=total_prompt,
        output_tokens=output_tokens,
        message_count=int(_num(row.get("message_count")) or 0),
        model=model,
        context_window=window,
        cache_read=cache_read,
        context_tokens=live,
    )

    grade = str(score.get("grade") or "")
    fill = score.get("fill_ratio")
    context_pct = round(float(fill) * 100, 1) if fill is not None else (
        round(min(1.0, live / window) * 100, 1) if live and window else None
    )
    now = time.time()
    cache = _cache_view(row, home, sid, now)
    sentence, action = _sentence(grade, context_pct, cache)

    return {
        "ok": True,
        "session_id": sid,
        "model": model,
        "quality": {
            "score": score.get("score"),
            "grade": grade,
            "drag": score.get("top_drag"),
            "compactions": score.get("compactions", 0),
            "toolCalls": int(_num(row.get("tool_call_count")) or 0),
        },
        "context": {"percent": context_pct, "tokens": live, "window": window},
        "cache": cache,
        "sentence": sentence,
        "action": action,
        "started_at": _num(row.get("started_at")),
        "generated_at": now,
    }


@router.post("/dashboard")
def dashboard(body: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    """Rebuild the Token Optimizer dashboard and open it, as a person's click (`--user`).

    Sync on purpose: FastAPI runs it in a worker thread, so the rebuild (about
    80 s cold on a large history) does not block the gateway.
    """
    try:
        to = _load_token_optimizer()
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
    args = [sys.executable, str(to["measure_py"]), "dashboard", "--user"]
    sid = str(body.get("session_id") or "").strip()
    if sid:
        args += ["--session", sid]
    env = {
        **os.environ,
        "TOKEN_OPTIMIZER_RUNTIME": "hermes",
        "HERMES_HOME": to["home"],
        "PYTHONUTF8": "1",
        "PYTHONIOENCODING": "utf-8",
    }
    try:
        proc = subprocess.run(args, env=env, capture_output=True, text=True, timeout=300)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {"ok": False, "error": str(exc)}
    local = ""
    for line in (proc.stdout or "").splitlines():
        if "Local:" in line and "file://" in line:
            local = line.split("file://", 1)[1].strip()
    if proc.returncode != 0 or not local:
        return {"ok": False, "error": (proc.stderr or proc.stdout or "dashboard failed")[-300:]}
    try:
        if sys.platform == "darwin":
            subprocess.Popen(["open", local], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, start_new_session=True)
        elif sys.platform.startswith("linux"):
            subprocess.Popen(["xdg-open", local], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError as exc:
        return {"ok": False, "error": f"Dashboard built at {local}, could not open it: {exc}"}
    return {"ok": True, "path": local}
