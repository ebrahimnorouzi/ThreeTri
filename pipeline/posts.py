"""Public race, plan and coaching posts for Bluesky."""

from __future__ import annotations

from datetime import date
import json

from config import RACE, SITE_URL
from plan import ROOT, read_plan

CONTENT_FILE = ROOT / "site" / "data" / "content.json"
POST_KINDS = ("quote", "tip", "workout", "video", "quote", "course", "workout")
EPOCH = date(1970, 1, 1)


def make_post(today: date, kind: str = "auto") -> str:
    day = (today - EPOCH).days
    rotation = day // 7 + today.weekday()
    content = json.loads(CONTENT_FILE.read_text(encoding="utf-8"))
    kind = POST_KINDS[today.weekday()] if kind == "auto" else kind
    url = SITE_URL
    if kind == "quote":
        item = content["quotes"][rotation % len(content["quotes"])]
        text = f"“{item['text']}” — {item['author']}"
        url += "#coach"
    elif kind == "tip":
        text = content["tips"][rotation % len(content["tips"])]
        url += "#coach"
    elif kind == "video":
        item = content["videos"][rotation % len(content["videos"])]
        text = f"Video guide: {item['title']}. {item['note']}"
        url = item["url"]
    elif kind == "course":
        text = "Freiburg Marathon: two laps, about 200 m ascent, and a 2:45 first-lap cutoff. The full-course limit is 5:45."
        url = RACE["url"]
    elif kind == "workout":
        plan = read_plan()
        workouts = [workout for week in plan["weeks"] for workout in week["workouts"]]
        upcoming = next((w for w in workouts if w["date"] >= today.isoformat()), None)
        if upcoming:
            text = f"On the Freiburg plan for {date.fromisoformat(upcoming['date']):%d %b}: {upcoming['title']}."
            if upcoming["minutes"]:
                text += f" Allow about {upcoming['minutes']} minutes."
            if upcoming["title"].startswith("HIIT"):
                text += " Do the hard reps only if the reassessment and recovery checks are met."
        else:
            text = "The Freiburg training calendar remains available as a reference for reviewing your marathon build."
        url += "#plan"
    else:
        raise ValueError(f"Unknown post kind: {kind}")

    suffix = f" #FreiburgMarathon\n{url}"
    limit = 300 - len(suffix)
    return (text if len(text) <= limit else text[:limit - 1].rstrip() + "…") + suffix
