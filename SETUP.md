# Freiburg Marathon setup

## GitHub Pages

In **Settings → Pages**, use **GitHub Actions** as the source. **Build Freiburg Marathon site** validates the CSV, builds the full plan and deploys the site from `main`. You can also run it from **Actions → Build Freiburg Marathon site → Run workflow**.

The public deployment includes the training guide, course information and prescribed workouts. Only the Garmin job on `main` reads `GARMIN_TOKEN_EBI`. The published website receives an encrypted snapshot and does not receive the token, plaintext stats, or SQLite database. The former deployment committed data to Git history. Moving the database out of the current tree leaves that older history intact.

## Private Garmin stats on Pages

The Pages workflow can read the existing repository secret `GARMIN_TOKEN_EBI`. It refreshes four times a day using Garmin tokens and can be dispatched manually with **Refresh the encrypted personal dashboard** enabled. The public website and race guide remain available if a sync fails. If the run reports an unsupported token format or authentication error, generate a fresh Garmin session with `scripts/mint_garmin_token.py` on your own computer and update `GARMIN_TOKEN_EBI` directly in GitHub Secrets. The compatible package version is pinned in `pipeline/requirements.txt`. If an earlier encrypted snapshot exists, the workflow carries it forward.

Open **Garmin device settings** on the dashboard and select the owner's private PEM file once per trusted browser. The browser then displays synced stats automatically. The browser stores a non-exportable decryption key locally and neither uploads the file nor sends decrypted workout details to the server. **Forget this browser** removes that browser’s saved key. Protect the original PEM file and use it only on trusted devices. The repository contains the matching public encryption key.

Activity metrics match the planned workout's date and sport. The dashboard lists each matching recording and labels it as a recording for that date. Manual workout logs are immediately available in the browser. The Garmin sync reads recent history and publishes only coarse two-kilometre location cells with session counts inside the encrypted snapshot. The public Freiburg map uses a fixed city view.

## Renew the GitHub token from your own computer

On your computer, sign in with GitHub CLI as an account that can manage this repository's secrets. Run the following in a checkout of this repository with Python 3.12 or later.

```bash
python -m pip install -r pipeline/requirements.txt
python scripts/mint_garmin_token.py --save-to-github
```

Enter Garmin credentials and any verification code only in your local terminal. The helper validates the Garmin session and passes the token directly to GitHub CLI through standard input. Running without `--save-to-github` writes an owner-only file if you prefer to set the secret in the GitHub website. Do not copy the token into chat or a commit.

## Local Garmin running history

Use a local Python 3.12 environment. The existing `GARMIN_TOKEN_EBI` configuration key is still supported. Set it in your local shell using a trusted local token store or follow the minting script’s interactive prompts.

```bash
python -m pip install -r pipeline/requirements.txt
python pipeline/run.py
python -m http.server 3000 --bind 127.0.0.1 --directory site
```

Use `python pipeline/run.py --offline` to rebuild from the database, or `--full` to fetch from the season start. The existing `data/threetri.db` filename is supported. If an earlier copy was already in use, keep it locally and the updated dashboard will select only Ebi’s runs and recovery. The private snapshot `site/data/dashboard.local.json` appears when the site is served on localhost. A local scheduled task can run the same refresh command automatically. All history stays in the local database.

For a sample, run `python pipeline/sample_data.py`. It creates synthetic running history when a local snapshot does not already exist. For optional external coaching, configure a provider described in `pipeline/coach.py` and explicitly run `python pipeline/run.py --coach`. That mode sends run summaries to the configured provider.

For local MCP, install `mcp/requirements.txt` and register `python /absolute/path/to/ThreeTri/mcp/threetri_mcp.py` as a stdio server. `THREETRI_DB` optionally sets the database path.

## Bluesky and editorial content

The workflow **Freiburg Marathon · Bluesky** draws from `site/data/content.json` and the dated plan. Update that content file for new coaching tips, quotes and videos. **Run workflow** defaults to a preview. Scheduled runs publish once per day when the existing `BLUESKY_HANDLE` and `BLUESKY_APP_PASSWORD` repository secrets are present. A same-day rerun of the scheduled post reuses its record key.

No Garmin account data is used for social posts. Video links point to source pages. Consistency points are calculated in the viewer’s browser from completed planned sessions and do not require a GitHub secret.
