"""Generate and validate a Garmin Connect session on a trusted local computer."""

from __future__ import annotations

import argparse
from datetime import date
import getpass
import os
from pathlib import Path
import subprocess
import sys

REPOSITORY = "ebrahimnorouzi/ThreeTri"
SECRET_NAME = "GARMIN_TOKEN_EBI"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--save-to-github", action="store_true", help=f"replace {SECRET_NAME} in {REPOSITORY} without writing a token file")
    args = parser.parse_args()
    try:
        from garminconnect import Garmin
    except ImportError:
        print("Install the packages in pipeline/requirements.txt first.", file=sys.stderr)
        return 1

    email = input("Garmin email: ").strip()
    password = getpass.getpass("Garmin password (hidden): ")
    is_cn = input("Is this a Garmin China (garmin.cn) account? [y/N]: ").strip().lower() == "y"
    garmin = Garmin(email, password, is_cn=is_cn, prompt_mfa=lambda: getpass.getpass("Garmin verification code (hidden): ").strip())
    try:
        garmin.login()
        today = date.today().isoformat()
        garmin.get_activities_by_date(today, today)
        token = garmin.client.dumps()
    except Exception as error:
        print(f"Garmin session could not be validated ({type(error).__name__}).", file=sys.stderr)
        return 1

    if args.save_to_github:
        try:
            result = subprocess.run(
                ["gh", "secret", "set", SECRET_NAME, "--repo", REPOSITORY],
                input=token, text=True, capture_output=True, check=False,
            )
        except FileNotFoundError:
            print("Install GitHub CLI or run without --save-to-github.", file=sys.stderr)
            return 1
        if result.returncode:
            print("GitHub CLI could not update the secret. Check its login and repository permissions, or run without --save-to-github.", file=sys.stderr)
            return 1
        print(f"Garmin session verified and saved in {REPOSITORY} as {SECRET_NAME}.")
        return 0

    path = Path("garmin_token.txt")
    try:
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            file.write(token)
    except FileExistsError:
        print("garmin_token.txt already exists. Move it before writing a fresh session.", file=sys.stderr)
        return 1
    print(f"Garmin session verified. The token is in {path.resolve()}.")
    print(f"Put its contents directly in GitHub Secrets as {SECRET_NAME}, then delete the local token file.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
