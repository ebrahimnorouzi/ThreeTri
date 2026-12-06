"""Fetch the owner's Garmin dashboard and write an encrypted Pages snapshot."""

from __future__ import annotations

import base64
from collections import Counter
from datetime import date, datetime, timedelta
import json
import os
from pathlib import Path
from zoneinfo import ZoneInfo

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from build import SITE_DATA, write_json
from compute import assemble_dashboard
from config import ATHLETE, SEASON_START, sport_for_garmin
from garmin import GarminTokenFormatError, _login, _one_day
from models import Activity

PUBLIC_KEY = Path(__file__).with_name("garmin-dashboard-public.pem")


def encrypt_report(report: dict, public_key_path: Path = PUBLIC_KEY) -> dict:
    public_key = serialization.load_pem_public_key(public_key_path.read_bytes())
    key = AESGCM.generate_key(bit_length=256)
    nonce = os.urandom(12)
    ciphertext = AESGCM(key).encrypt(nonce, json.dumps(report, ensure_ascii=False).encode(), None)
    wrapped_key = public_key.encrypt(
        key, padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None)
    )

    def encode(data: bytes) -> str:
        return base64.b64encode(data).decode("ascii")

    return {"version": 1, "key": encode(wrapped_key), "nonce": encode(nonce), "data": encode(ciphertext)}


def number(value, lower: float, upper: float) -> float | None:
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if lower <= result <= upper else None


def activity_sport(record: dict) -> str:
    kind = (record.get("activityType") or {}).get("typeKey", "")
    if sport_for_garmin(kind):
        return "Run"
    if kind in {"strength_training", "strength", "calisthenics"}:
        return "Strength"
    if any(value in kind for value in ("cycl", "bik", "ride")):
        return "Cycling"
    if "swim" in kind:
        return "Swimming"
    if "hiking" in kind or kind == "walking":
        return "Walking and hiking"
    if "climb" in kind or "boulder" in kind:
        return "Climbing"
    return "Other"


def activity_stats(record: dict) -> dict | None:
    sport = activity_sport(record)
    if sport not in {"Run", "Strength"}:
        return None
    if not record.get("activityId"):
        return None
    try:
        day = date.fromisoformat((record.get("startTimeLocal") or record.get("startTimeGMT") or "")[:10])
    except ValueError:
        return None
    seconds = number(record.get("movingDuration") or record.get("duration"), 1, 100000)
    meters = number(record.get("distance"), 1, 300000) if sport == "Run" else None
    return {
        "id": str(record["activityId"]), "sport": sport, "date": day.isoformat(),
        "minutes": round(seconds / 60, 1) if seconds else None,
        "distance_km": round(meters / 1000, 2) if meters else None,
        "pace_seconds": round(seconds * 1000 / meters) if seconds and meters else None,
        "elevation_m": number(record.get("elevationGain"), 0, 20000) if sport == "Run" else None,
        "avg_hr": number(record.get("averageHR"), 25, 250),
        "calories": number(record.get("calories"), 1, 20000),
    }


def training_areas(records: list[dict]) -> list[dict]:
    counts: Counter = Counter()
    for record in records:
        sport = activity_sport(record)
        lat = number(record.get("startLatitude"), -90, 90)
        lon = number(record.get("startLongitude"), -180, 180)
        if lat is not None and lon is not None and (lat or lon):
            # Two-kilometre grid cells. Exact coordinates and routes are never exported.
            counts[round(lat * 50) / 50, round(lon * 50) / 50, sport] += 1
    return [{"lat": lat, "lon": lon, "sport": sport, "count": count}
            for (lat, lon, sport), count in counts.most_common(100)]


def vo2_history(garmin, today: date, workout_stats: list[dict]) -> list[dict]:
    points = {}
    days = {today.isoformat(), (today - timedelta(days=1)).isoformat()}
    days.update(sorted({w["date"] for w in workout_stats if w["sport"] == "Run"}, reverse=True)[:8])
    for day in sorted(days):
        try:
            rows = garmin.get_max_metrics(day) or []
        except Exception:
            continue
        if isinstance(rows, dict):
            rows = [rows]
        for row in rows:
            generic = row.get("generic") or {}
            sample_day = generic.get("calendarDate") or row.get("calendarDate") or day
            value = number(generic.get("vo2MaxPrecise") or generic.get("vo2MaxValue"), 10, 100)
            if value is not None:
                try:
                    points[date.fromisoformat(sample_day).isoformat()] = round(value, 1)
                except (TypeError, ValueError):
                    continue
    return [{"date": day, "value": value} for day, value in sorted(points.items())]


def build_report(garmin, now: datetime) -> dict:
    today = now.date()
    after = min(date.fromisoformat(SEASON_START), today - timedelta(days=84))
    records = garmin.get_activities_by_date(after.isoformat(), today.isoformat()) or []
    deduplicated = {str(record["activityId"]): record for record in records if record.get("activityId")}
    records = list(deduplicated.values())
    runs = [activity for row in records if (activity := Activity.from_garmin(ATHLETE["id"], row))]
    wellness = [_one_day(garmin, ATHLETE["id"], (today - timedelta(days=i)).isoformat()) for i in range(3)]
    report = assemble_dashboard(runs, wellness, now)
    report["workouts"] = sorted(
        [stats for row in records if (stats := activity_stats(row))],
        key=lambda stats: stats["date"], reverse=True,
    )
    report["areas"] = training_areas(records)
    report["vo2"] = vo2_history(garmin, today, report["workouts"])
    return report


def main() -> None:
    token = os.environ.get(ATHLETE["garmin_secret"], "").strip()
    if not token:
        raise SystemExit("GARMIN_TOKEN_EBI is unavailable to this workflow.")
    try:
        garmin = _login(token)
    except GarminTokenFormatError:
        raise SystemExit("Garmin token sync stopped: unsupported stored token format.") from None
    except Exception as error:
        raise SystemExit(f"Garmin token authentication did not complete ({type(error).__name__}).") from None

    try:
        report = build_report(garmin, datetime.now(ZoneInfo("Europe/Berlin")))
        write_json(SITE_DATA / "garmin.enc.json", encrypt_report(report))
    except Exception as error:
        raise SystemExit(f"Garmin data retrieval or encryption did not complete ({type(error).__name__}).") from None
    print("Encrypted Garmin dashboard prepared for Pages.")


if __name__ == "__main__":
    main()
