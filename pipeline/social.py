"""Publish public training-guide content to Bluesky using the configured app password."""

from __future__ import annotations

import argparse
from datetime import date, datetime, time, timezone
import os
from zoneinfo import ZoneInfo

from posts import make_post

PDS = "https://bsky.social"
COLLECTION = "app.bsky.feed.post"
KINDS = ("auto", "quote", "tip", "workout", "video", "course")
TID_ALPHABET = "234567abcdefghijklmnopqrstuvwxyz"


def post_key(today: date, kind: str) -> str:
    posted_at = datetime.combine(today, time.min, ZoneInfo("Europe/Berlin"))
    value = (int(posted_at.timestamp()) * 1_000_000 << 10) | KINDS.index(kind)
    return "".join(TID_ALPHABET[(value >> shift) & 31] for shift in range(60, -1, -5))


def post_bluesky(text: str, today: date, kind: str, handle: str, password: str) -> None:
    import requests

    session = requests.post(
        f"{PDS}/xrpc/com.atproto.server.createSession",
        json={"identifier": handle, "password": password}, timeout=30,
    )
    session.raise_for_status()
    auth = session.json()
    headers = {"Authorization": f"Bearer {auth['accessJwt']}"}
    key = post_key(today, kind)

    # Reuse a post key on reruns and leave an existing published post intact.
    existing = requests.get(
        f"{PDS}/xrpc/com.atproto.repo.getRecord",
        headers=headers,
        params={"repo": auth["did"], "collection": COLLECTION, "rkey": key}, timeout=30,
    )
    if existing.ok:
        print("The scheduled Bluesky post already exists.")
        return
    if existing.status_code not in (400, 404) or existing.json().get("error") != "RecordNotFound":
        existing.raise_for_status()

    body, uri = text.rsplit("\n", 1)
    start = len((body + "\n").encode())
    record = {
        "$type": COLLECTION,
        "text": text,
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "langs": ["en"],
        "facets": [{
            "index": {"byteStart": start, "byteEnd": start + len(uri.encode())},
            "features": [{"$type": "app.bsky.richtext.facet#link", "uri": uri}],
        }],
    }
    result = requests.post(
        f"{PDS}/xrpc/com.atproto.repo.createRecord", headers=headers,
        json={"repo": auth["did"], "collection": COLLECTION, "rkey": key, "record": record}, timeout=30,
    )
    result.raise_for_status()
    print(f"Published {result.json()['uri']}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kind", choices=KINDS, default="auto")
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    today = datetime.now(ZoneInfo("Europe/Berlin")).date()
    text = make_post(today, args.kind)
    if not args.publish:
        print(text)
        return
    handle, password = os.getenv("BLUESKY_HANDLE"), os.getenv("BLUESKY_APP_PASSWORD")
    if not handle or not password:
        parser.exit(0, "Bluesky credentials are unavailable. No post was published.\n")
    try:
        post_bluesky(text, today, args.kind, handle, password)
    except Exception as exc:
        parser.exit(1, f"Bluesky publishing failed ({type(exc).__name__}).\n")


if __name__ == "__main__":
    main()
