"""Freiburg Marathon event and single-athlete data settings."""

from __future__ import annotations

PLAN_START = "2026-12-07"
SEASON_START = PLAN_START
RACE = {
    "name": "Freiburg Marathon",
    "short_name": "Freiburg 2027",
    "date": "2027-04-04",
    "start_iso": "2027-04-04T09:00:00+02:00",
    "start_label": "Marathon waves at 09:00 and 09:10 local time",
    "location": "Freiburg im Breisgau, Germany",
    "distance_km": 42.195,
    "url": "https://mein-freiburgmarathon.de/lauf/marathon/",
}
SITE_URL = "https://ebrahimnorouzi.github.io/ThreeTri/"
ATHLETE = {
    "id": "ebi",
    "name": "Ebi",
    "garmin_secret": "GARMIN_TOKEN_EBI",
}
SPORTS = {"run": {"label": "Run"}}


def sport_for_strava(activity_type: str, sport_type: str | None = None) -> str | None:
    return "run" if (sport_type or activity_type) in {"Run", "TrailRun", "VirtualRun"} else None


def sport_for_garmin(type_key: str | None) -> str | None:
    key = (type_key or "").lower()
    return "run" if key in {"track", "run", "ultra_run"} or "running" in key or key.endswith("_run") else None
