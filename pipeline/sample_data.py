"""Render explicitly synthetic running history for local dashboard testing."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from build import SITE_DATA, main as build_public, write_json
from compute import assemble_dashboard
from config import ATHLETE
from models import Activity


def main() -> None:
    build_public()
    out = SITE_DATA / "dashboard.local.json"
    if out.exists():
        raise SystemExit(f"{out.name} already exists. Move it before rendering synthetic data.")
    today = datetime.now(ZoneInfo("Europe/Berlin"))
    sample = [
        Activity(
            athlete_id=ATHLETE["id"], source="sample", activity_id=str(i), sport="run",
            name="Sample easy run", start_local=(today - timedelta(days=i)).isoformat(),
            distance_m=distance, moving_s=int(distance * .45), elapsed_s=int(distance * .45),
            elevation_m=20, avg_hr=None, max_hr=None, avg_speed=None, suffer_score=None, kudos=0,
        )
        for i, distance in ((1, 4200), (3, 3800), (5, 5500))
    ]
    write_json(out, assemble_dashboard(sample, [], today))
    print(f"Wrote synthetic running history to {out}")


if __name__ == "__main__":
    main()
