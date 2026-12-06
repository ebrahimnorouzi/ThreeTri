"""Read the same dated workout calendar used to prepare the Garmin workouts."""

from __future__ import annotations

import csv
from datetime import date, timedelta
from pathlib import Path

from config import PLAN_START, RACE

ROOT = Path(__file__).resolve().parent.parent
PLAN_FILE = ROOT / "plan" / "freiburg-2027.csv"
WEEK_COUNT = 17


def read_plan(path: Path = PLAN_FILE) -> dict:
    start = date.fromisoformat(PLAN_START)
    end = date.fromisoformat(RACE["date"])
    if start.weekday() != 0 or end != start + timedelta(days=WEEK_COUNT * 7 - 1):
        raise ValueError("The plan must span 17 complete weeks ending on race day")

    weeks = [
        {"number": number, "start": (start + timedelta(weeks=number - 1)).isoformat(),
         "phase": "", "workouts": []}
        for number in range(1, WEEK_COUNT + 1)
    ]
    dates: set[date] = set()
    names: set[str] = set()
    with path.open(encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file):
            day = date.fromisoformat(row["date"])
            number = (day - start).days // 7 + 1
            name = row["garmin_name"]
            sport = row["sport"]
            if not start <= day <= end or int(row["week"]) != number:
                raise ValueError(f"{name}: workout falls outside its plan week")
            if day in dates or name in names:
                raise ValueError(f"{name}: duplicate workout name or date")
            if sport not in {"Run", "Strength"} or not row["steps_in_order"]:
                raise ValueError(f"{name}: missing workout steps or invalid sport")
            week = weeks[number - 1]
            if week["phase"] and week["phase"] != row["phase"]:
                raise ValueError(f"{name}: inconsistent week phase")
            week["phase"] = row["phase"]
            week["workouts"].append({
                "date": day.isoformat(),
                "name": name,
                "title": name.split(maxsplit=3)[3],
                "sport": sport,
                "minutes": int(row["approx_minutes"]) if row["approx_minutes"] else None,
                "steps": row["steps_in_order"].split(" → "),
                "target": row["target"],
                "notes": row["notes"],
            })
            dates.add(day)
            names.add(name)

    for week in weeks:
        week["workouts"].sort(key=lambda workout: workout["date"])
        run_days = [
            date.fromisoformat(workout["date"]).weekday()
            for workout in week["workouts"] if workout["sport"] == "Run"
        ]
        if run_days != [1, 3, 6]:
            raise ValueError(f"Week {week['number']} must have a Tuesday, Thursday and Sunday run")
    return {"start": PLAN_START, "end": RACE["date"], "weeks": weeks}
