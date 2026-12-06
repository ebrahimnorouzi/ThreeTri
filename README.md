# Road to Freiburg

Ebi’s single-athlete training dashboard for the **Freiburg Marathon on 4 April 2027**. The project keeps the existing [GitHub Pages address](https://ebrahimnorouzi.github.io/ThreeTri/).

- **Plan** — 17 weeks from 7 December 2026, 51 runs and 24 strength sessions. Each entry has the workout steps, timing, effort and recovery instructions.
- **Progress** — check off sessions and earn 10 consistency points per session. Completion is stored in the browser. The private Garmin view shows workout stats, weekly volume, VO₂ max, and coarse training areas.
- **Race guide** — Freiburg city map, course landmarks, elevation, start waves, first-lap and finish limits, and aid-station notes based on the [organizer’s marathon page](https://mein-freiburgmarathon.de/lauf/marathon/).
- **Coaching** — Laufcampus guidance, rotating quotes and video resources. The Bluesky workflow rotates public plan notes, quotes, videos and course information.
- **Local history** — the Garmin pipeline upserts Ebi’s runs and recovery data into SQLite. The optional MCP server can read the training plan and local runs.

## Run locally

```bash
python pipeline/build.py
python -m http.server 3000 --bind 127.0.0.1 --directory site
```

Open [the local dashboard](http://127.0.0.1:3000). [Setup](SETUP.md) covers Garmin sync, coaching, Bluesky and Pages. The dated calendar lives in [plan/freiburg-2027.csv](plan/freiburg-2027.csv) and feeds both the site and the social workflow.
