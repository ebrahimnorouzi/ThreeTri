"""Update a local, single-athlete running dashboard from Garmin Connect."""

from __future__ import annotations

import argparse
from contextlib import closing
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from build import SITE_DATA, main as build_public, write_json
from compute import assemble_dashboard, running_activities
from config import ATHLETE, SEASON_START
import store


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--full", action="store_true", help="fetch from the season start")
    parser.add_argument("--offline", action="store_true", help="render the SQLite history without fetching")
    parser.add_argument("--garmin-days", type=int, default=14, help="number of recovery days to fetch")
    parser.add_argument("--coach", action="store_true", help="enable the configured external coach provider")
    args = parser.parse_args()
    if args.garmin_days < 0:
        parser.error("--garmin-days must be non-negative")
    if args.offline and args.coach:
        parser.error("--offline cannot be used with --coach")

    build_public()
    now = datetime.now(ZoneInfo("Europe/Berlin"))
    season_start = date.fromisoformat(SEASON_START)
    with closing(store.connect()) as conn:
        history = running_activities(store.load_activities(conn))
        if not args.offline:
            from garmin import fetch_athlete

            latest = max((activity.day for activity in history), default=season_start)
            after = season_start if args.full else max(season_start, latest - timedelta(days=2))
            if after <= now.date():
                activities, wellness = fetch_athlete(ATHLETE, after, now.date(), args.garmin_days)
                store.save_activities(conn, activities)
                store.save_wellness(conn, wellness)
                history = running_activities(store.load_activities(conn))

        notes = {}
        summary = None
        if args.coach:
            import coach

            new_notes, model, when = coach.analyze(history, store.load_notes(conn))
            store.save_notes(conn, new_notes, model, when)
            notes = store.load_notes(conn)
            monday = now.date() - timedelta(days=now.weekday())
            y, w, _ = now.isocalendar()
            week = f"{y}-W{w:02d}"
            summary = store.load_summaries(conn).get((ATHLETE["id"], week))
            if not summary:
                summary = coach.summarize_week(
                    ATHLETE["name"], "marathon", [a for a in history if monday <= a.day <= now.date()]
                )
                if summary:
                    store.save_summary(conn, ATHLETE["id"], week, summary, coach.model_label(), when)

        dashboard = assemble_dashboard(history, store.load_wellness(conn), now, notes, summary)
    out = SITE_DATA / "dashboard.local.json"
    write_json(out, dashboard)
    print(f"Wrote {out} with {len(history)} recorded runs")


if __name__ == "__main__":
    main()
