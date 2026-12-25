#!/bin/sh
# Proposes what the pricing page changed as a pull request: one branch, on top of which each new reading is
# committed, so it is never forced. It never merges. Run by .github/workflows/prices.yml, in a clone that has
# every branch and its history, with `gh` signed in.
set -eu

BRANCH=prices-page
BASE=main
TITLE="fix(prices): what the pricing page changed"
BOT="github-actions[bot]"
ADDRESS="41898282+$BOT@users.noreply.github.com"
export GIT_AUTHOR_NAME="$BOT" GIT_COMMITTER_NAME="$BOT"
export GIT_AUTHOR_EMAIL="$ADDRESS" GIT_COMMITTER_EMAIL="$ADDRESS"

if git rev-parse --verify --quiet "refs/remotes/origin/$BRANCH" >/dev/null; then
  git switch --create "$BRANCH" "origin/$BRANCH"
  git merge --no-edit "origin/$BASE"
else
  git switch --create "$BRANCH" "origin/$BASE"
fi

# 1 says that the page differs; anything above, that it was not read.
found=0
report=$(bun scripts/prices.ts --write) || found=$?
printf '%s\n' "$report"
[ "$found" -le 1 ] || exit "$found"

# The script writes our table and nothing else: what differs in the clone is what it wrote.
if git diff --quiet; then
  # Nothing written, so nothing may have differed: a script that failed ends with 1 too.
  [ "$found" -eq 0 ]
else
  git commit --quiet --message "$TITLE" --message "$report" --all
  git push origin "$BRANCH"
  # A pull request opened with the token of a workflow starts no check: they are asked for here.
  gh workflow run check.yml --ref "$BRANCH"
fi

# Nothing to propose when the branch holds what the base holds: merged, or the page went back.
if git diff --quiet "origin/$BASE" HEAD; then exit 0; fi
open=$(gh pr list --head "$BRANCH" --state open --json number --jq length)
if [ "$open" -eq 0 ]; then
  gh pr create --base "$BASE" --head "$BRANCH" --title "$TITLE" \
    --body "Read from the pricing page by \`scripts/prices.ts\`, each commit saying what differed. Nothing merges it by itself."
fi
