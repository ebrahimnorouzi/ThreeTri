"""Running-only dashboard from the local activity and recovery history."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta

from config import ATHLETE, RACE, SEASON_START
from models import Activity, DailyWellness


def running_activities(activities: list[Activity]) -> list[Activity]:
    return [
        activity for activity in activities
        if activity.athlete_id == ATHLETE["id"] and activity.sport == "run"
    ]


def _totals(activities: list[Activity]) -> dict:
    return {
        "runs": len(activities),
        "distance_km": round(sum(activity.distance_km for activity in activities), 2),
        "minutes": round(sum(activity.moving_s for activity in activities) / 60),
        "longest_km": round(max((activity.distance_km for activity in activities), default=0), 2),
    }


def _activity_view(activity: Activity, notes: dict) -> dict:
    pace = None
    if activity.distance_km > 0 and activity.moving_s > 0:
        minutes, seconds = divmod(round(activity.moving_s / activity.distance_km), 60)
        pace = f"{minutes}:{seconds:02d} /km"
    return {
        "date": activity.day.isoformat(),
        "name": activity.name,
        "distance_km": round(activity.distance_km, 2),
        "minutes": round(activity.moving_min),
        "pace": pace,
        "coach_note": notes.get((activity.source, activity.activity_id)),
    }


def _recovery(wellness: list[DailyWellness], today: date) -> dict | None:
    recent = [
        row for row in wellness
        if row.athlete_id == ATHLETE["id"]
        and 0 <= (today - date.fromisoformat(row.date)).days <= 7
        and any(value is not None for value in (row.hrv, row.rhr, row.sleep_hours, row.body_battery))
    ]
    if not recent:
        return None
    latest = max(recent, key=lambda row: row.date)
    return {
        "date": latest.date,
        "hrv": latest.hrv,
        "rhr": latest.rhr,
        "sleep_hours": latest.sleep_hours,
        "body_battery": latest.body_battery,
    }


def assemble_dashboard(
    activities: list[Activity],
    wellness: list[DailyWellness],
    now: datetime,
    notes: dict | None = None,
    summary: str | None = None,
) -> dict:
    today = now.date()
    season_start = date.fromisoformat(SEASON_START)
    monday = today - timedelta(days=today.weekday())
    runs = [activity for activity in running_activities(activities) if activity.day <= today]
    season = [activity for activity in runs if activity.day >= season_start]
    by_week: dict[date, list[Activity]] = defaultdict(list)
    for activity in season:
        by_week[activity.day - timedelta(days=activity.day.weekday())].append(activity)
    week_starts = [
        monday - timedelta(weeks=offset) for offset in range(11, -1, -1)
        if monday - timedelta(weeks=offset) >= season_start
    ]
    recent = sorted(runs, key=lambda activity: activity.start_local, reverse=True)[:8]
    return {
        "race": RACE,
        "athlete": {"name": ATHLETE["name"]},
        "updated": now.isoformat(timespec="seconds"),
        "season": _totals(season),
        "this_week": _totals(by_week[monday]),
        "weekly": [{"start": week.isoformat(), **_totals(by_week[week])} for week in week_starts],
        "recent": [_activity_view(activity, notes or {}) for activity in recent],
        "recovery": _recovery(wellness, today),
        "coach_summary": summary,
    }
