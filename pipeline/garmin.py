"""Read Garmin running activities and daily recovery for the local dashboard."""

from __future__ import annotations

import base64
import binascii
import json
import os
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

from models import Activity, DailyWellness

try:
    from garminconnect import Garmin
    _HAVE_GARMIN = True
except Exception:  # library not installed (e.g. local dev without it)
    _HAVE_GARMIN = False


def _g(d, *path, default=None):
    """Safely walk nested dict/list responses: _g(obj, 'a', 0, 'b')."""
    cur = d
    for key in path:
        try:
            cur = cur[key]
        except (KeyError, IndexError, TypeError):
            return default
    return cur if cur is not None else default


class GarminTokenFormatError(ValueError):
    """The stored value is not a Garmin DI session."""


def _token_json(value: str) -> str:
    """Accept the Garmin export and older copies wrapped in Base64."""
    cleaned = value.strip().lstrip("\ufeff")
    try:
        session = json.loads(cleaned)
    except ValueError:
        encoded = "".join(cleaned.split())
        try:
            decoded = base64.b64decode(encoded + "=" * (-len(encoded) % 4), altchars=b"-_", validate=True)
            session = json.loads(decoded)
        except (binascii.Error, UnicodeError, ValueError):
            raise GarminTokenFormatError("Expected Garmin session JSON or its Base64 encoding.") from None

    if not isinstance(session, dict) or not isinstance(session.get("di_token"), str) or not session["di_token"].strip():
        raise GarminTokenFormatError("The saved token is missing the Garmin DI access token.")
    fields = ("di_token", "di_refresh_token", "di_client_id")
    if any(field in session and session[field] is not None and not isinstance(session[field], str) for field in fields):
        raise GarminTokenFormatError("The saved Garmin session contains invalid token fields.")
    return json.dumps({field: session.get(field) for field in fields}, separators=(",", ":"))


def _login(stored_token: str):
    session = _token_json(stored_token)
    if not _HAVE_GARMIN:
        raise RuntimeError("The Garmin client is unavailable.")
    garmin = Garmin()
    # Passing a protected file uses the documented token-store path. Garmin's
    # login method otherwise guesses whether the argument is a path by length.
    with TemporaryDirectory(prefix="garmin-session-") as directory:
        path = Path(directory) / "garmin_tokens.json"
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            file.write(session)
        garmin.login(str(path))
        # Keep the refreshed in-memory tokens, and prevent later requests
        # from persisting a token into this temporary path.
        garmin.client._tokenstore_path = None
    return garmin


def _body_battery_morning(rows) -> float | None:
    """Body Battery 'on waking' ≈ the earliest reading of the day."""
    if not rows:
        return None
    arr = _g(rows, 0, "bodyBatteryValuesArray", default=[]) or []
    levels = [pt[1] for pt in arr if isinstance(pt, list) and len(pt) >= 2 and pt[1] is not None]
    return float(levels[0]) if levels else None


def _one_day(g, aid: str, d: str) -> DailyWellness:
    w = DailyWellness(athlete_id=aid, date=d)
    try:
        sleep = g.get_sleep_data(d) or {}
        secs = _g(sleep, "dailySleepDTO", "sleepTimeSeconds")
        if secs:
            w.sleep_hours = round(secs / 3600.0, 2)
        w.sleep_score = _g(sleep, "dailySleepDTO", "sleepScores", "overall", "value")
    except Exception:
        pass
    try:
        hrv = g.get_hrv_data(d) or {}
        w.hrv = _g(hrv, "hrvSummary", "lastNightAvg")
    except Exception:
        pass
    try:
        rhr = g.get_rhr_day(d) or {}
        w.rhr = (_g(rhr, "restingHeartRate")
                 or _g(rhr, "allMetrics", "metricsMap", "WELLNESS_RESTING_HEART_RATE", 0, "value"))
    except Exception:
        pass
    try:
        w.body_battery = _body_battery_morning(g.get_body_battery(d, d))
    except Exception:
        pass
    try:
        tr = g.get_training_readiness(d) or []
        w.readiness = _g(tr, 0, "score")
    except Exception:
        pass
    try:
        stats = g.get_stats(d) or {}
        w.stress_avg = _g(stats, "averageStressLevel")
    except Exception:
        pass
    return w


def fetch_athlete(
    athlete: dict, after: date, today: date | None = None, wellness_days: int = 14
) -> tuple[list[Activity], list[DailyWellness]]:
    """Fetch one athlete's activities (since `after`) AND recent wellness in a
    single login. Returns ([], []) on any failure (non-fatal) so one athlete's
    expired token never breaks the whole run."""
    today = today or date.today()
    if not _HAVE_GARMIN:
        print(f"  [garmin] {athlete['id']}: garminconnect not installed — skipping")
        return [], []
    token = os.environ.get(athlete["garmin_secret"], "").strip()
    if not token:
        print(f"  [garmin] {athlete['id']}: no {athlete['garmin_secret']} environment variable — skipping")
        return [], []

    try:
        g = _login(token)
    except Exception as exc:  # expired token, Cloudflare, etc.
        print(f"  [garmin] {athlete['id']}: login/resume failed ({type(exc).__name__}); "
              f"re-mint with scripts/mint_garmin_token.py if this persists")
        return [], []

    # --- activities ---
    activities: list[Activity] = []
    skipped = 0
    try:
        raw = g.get_activities_by_date(after.isoformat(), today.isoformat()) or []
        for a in raw:
            act = Activity.from_garmin(athlete["id"], a)
            if act is None:
                skipped += 1
            else:
                activities.append(act)
        print(f"  [garmin] {athlete['id']}: {len(activities)} activities since {after} (+{skipped} non-running)")
    except Exception as exc:
        print(f"  [garmin] {athlete['id']}: activities fetch failed ({type(exc).__name__})")

    # --- wellness ---
    wellness: list[DailyWellness] = []
    for n in range(wellness_days):
        d = (today - timedelta(days=n)).isoformat()
        try:
            wellness.append(_one_day(g, athlete["id"], d))
        except Exception as exc:
            print(f"  [garmin] {athlete['id']} {d}: {type(exc).__name__}")
    got = sum(1 for w in wellness if w.hrv or w.sleep_hours or w.rhr)
    print(f"  [garmin] {athlete['id']}: {got}/{len(wellness)} wellness days with data")
    return activities, wellness
