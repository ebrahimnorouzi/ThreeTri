"""Build the public Pages data from the race configuration and training plan."""

import json
from pathlib import Path
from shutil import copyfile

from config import ATHLETE, RACE
from plan import PLAN_FILE, ROOT, read_plan

SITE_DATA = ROOT / "site" / "data"


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    temporary.replace(path)


def main() -> None:
    plan = read_plan()
    write_json(SITE_DATA / "plan.json", {"race": RACE, "athlete": ATHLETE["name"], **plan})
    copyfile(PLAN_FILE, SITE_DATA / PLAN_FILE.name)
    print(f"Built {len(plan['weeks'])} weeks and {sum(len(week['workouts']) for week in plan['weeks'])} workouts")


if __name__ == "__main__":
    main()
