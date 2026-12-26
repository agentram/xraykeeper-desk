#!/usr/bin/env python3
"""Check that the release documents agree with the canonical version."""
import argparse
import re
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--base-version", help="VERSION on the pull request base")
args = parser.parse_args()

root = Path(__file__).resolve().parents[1]
version = (root / "VERSION").read_text().strip()
if not re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", version):
    raise SystemExit("VERSION must be a plain semantic version")
changelog = (root / "CHANGELOG.md").read_text()
headings = re.findall(r"^## ([0-9]+\.[0-9]+\.[0-9]+)(?:$| )", changelog, re.M)
if not headings or headings[0] != version:
    raise SystemExit("Top numbered CHANGELOG entry must match VERSION")
# The installed Desk reads this in the release and says whether the servers need a deploy.
if not re.search(r"\bEmbeds Core \d+\.\d+\.\d+\b", changelog.split("\n## ")[1]):
    raise SystemExit("Top CHANGELOG entry must say which Core it has: Embeds Core X.Y.Z.")
if f"Version **{version}**." not in (root / "README.md").read_text():
    raise SystemExit("README version must match VERSION")
if args.base_version is not None:
    candidate = tuple(int(part) for part in version.split("."))
    base = tuple(int(part) for part in args.base_version.split("."))
    if candidate <= base:
        raise SystemExit(f"Increase VERSION above {args.base_version} before merging")
print(f"Release metadata matches {version}")
