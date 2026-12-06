"""Read-only local MCP server for the Freiburg plan and the athlete's own runs."""

from __future__ import annotations

from contextlib import closing
from datetime import date, timedelta
import os
from pathlib import Path
import sqlite3
import sys

from mcp.server.fastmcp import FastMCP

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
from config import ATHLETE, SEASON_START
from plan import read_plan
from store import DEFAULT_DB

mcp = FastMCP("freiburg-marathon")


def _connect() -> sqlite3.Connection:
    path = Path(os.environ.get("THREETRI_DB", str(DEFAULT_DB))).expanduser().resolve()
    conn = sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


@mcp.tool()
def training_plan(week: int | None = None) -> dict:
    """Get the Freiburg Marathon training plan, optionally for one of weeks 1–17."""
    plan = read_plan()
    if week is not None:
        if not 1 <= week <= len(plan["weeks"]):
            raise ValueError("Choose a training week from 1 to 17")
        plan["weeks"] = [plan["weeks"][week - 1]]
    return plan


@mcp.tool()
def query_runs(since: str = SEASON_START, limit: int = 50) -> list[dict]:
    """Get local recorded runs since an ISO date, newest first."""
    since = date.fromisoformat(since).isoformat()
    with closing(_connect()) as conn:
        return [dict(row) for row in conn.execute(
            """SELECT day, name, distance_m, moving_s, elevation_m, avg_hr
               FROM activities WHERE athlete_id = ? AND sport = 'run' AND day >= ?
               ORDER BY start_local DESC LIMIT ?""",
            (ATHLETE["id"], since, max(1, min(200, limit))),
        )]


@mcp.tool()
def weekly_totals(since: str = SEASON_START) -> list[dict]:
    """Summarize running sessions, distance and minutes from the local database."""
    since = date.fromisoformat(since).isoformat()
    with closing(_connect()) as conn:
        runs = conn.execute(
            "SELECT day, distance_m, moving_s FROM activities WHERE athlete_id = ? AND sport = 'run' AND day >= ?",
            (ATHLETE["id"], since),
        ).fetchall()
    weeks = {}
    for run in runs:
        day = date.fromisoformat(run["day"])
        monday = (day - timedelta(days=day.weekday())).isoformat()
        week = weeks.setdefault(monday, {"week": monday, "runs": 0, "distance_km": 0.0, "minutes": 0.0})
        week["runs"] += 1
        week["distance_km"] += run["distance_m"] / 1000
        week["minutes"] += run["moving_s"] / 60
    return [
        {**week, "distance_km": round(week["distance_km"], 2), "minutes": round(week["minutes"])}
        for _, week in sorted(weeks.items())
    ]


@mcp.tool()
def wellness_recent(days: int = 14) -> list[dict]:
    """Get the recent local Garmin recovery records for the configured runner."""
    with closing(_connect()) as conn:
        return [dict(row) for row in conn.execute(
            "SELECT date, hrv, rhr, sleep_hours, body_battery FROM wellness WHERE athlete_id = ? ORDER BY date DESC LIMIT ?",
            (ATHLETE["id"], max(1, min(90, days))),
        )]


if __name__ == "__main__":
    mcp.run(transport="stdio")
