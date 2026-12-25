#!/bin/sh
# Proposes what the pricing page changed as a pull request, on one branch. Each proposal is a commit on top of
# it that holds the files of the base and the prices of the page: never forced, never in conflict. Nothing here
# merges it. Run by .github/workflows/prices.yml, in a clone that has every branch and its history, with `gh`
# signed in.
set -eu

BRANCH=prices-page
BASE=main
TABLE=src/domain/prices.json
TITLE="fix(prices): what the pricing page changed"
BOT="github-actions[bot]"
ADDRESS="41898282+$BOT@users.noreply.github.com"
export GIT_AUTHOR_NAME="$BOT" GIT_COMMITTER_NAME="$BOT"
export GIT_AUTHOR_EMAIL="$ADDRESS" GIT_COMMITTER_EMAIL="$ADDRESS"

git switch --quiet --detach "origin/$BASE"

# 1 says that the page differs; anything above, that it was not read.
found=0
report=$(bun scripts/prices.ts --write) || found=$?
printf '%s\n' "$report"
[ "$found" -le 1 ] || exit "$found"

# The script writes our table and nothing else.
if git diff --quiet; then
  # Nothing written, so nothing may have differed: a script that failed ends with 1 too.
  [ "$found" -eq 0 ]
  proposes=false
  subject="chore(prices): nothing left to propose"
  said="The pricing page says what $BASE holds. A pull request still open on this branch changes no price now, and can be closed."
else
  proposes=true
  subject=$TITLE
  said=$report
fi

# The branch is out of date when it holds other prices than these, or not the last change of the base to them.
# With nothing to propose, that brings a proposal the page took back to what the base holds.
branch=$(git rev-parse --verify --quiet "refs/remotes/origin/$BRANCH") || branch=
outdated=$proposes
if [ -n "$branch" ]; then
  changed=$(git log -1 --format=%H "origin/$BASE" -- "$TABLE")
  if git diff --quiet "$branch" -- "$TABLE" && git merge-base --is-ancestor "$changed" "$branch"; then
    outdated=false
  else
    outdated=true
  fi
fi
if "$outdated"; then
  git add --update
  branch=$(git commit-tree "$(git write-tree)" ${branch:+-p "$branch"} -p "origin/$BASE" -m "$subject" -m "$said")
  git push --quiet origin "$branch:refs/heads/$BRANCH"
fi
"$proposes" || exit 0

# Ours only: a fork may have a branch of the same name. One open is enough, and one closed without being
# merged keeps what it held refused.
ours=".isCrossRepository | not"
refused=".state == \"CLOSED\" and .headRefOid == \"$branch\""
known=$(gh pr list --head "$BRANCH" --state all --limit 100 --json state,isCrossRepository,headRefOid \
  --jq "[.[] | select(($ours) and (.state == \"OPEN\" or ($refused)))] | length")
if [ "$known" -eq 0 ]; then
  gh pr create --base "$BASE" --head "$BRANCH" --title "$TITLE" \
    --body "Read from the pricing page by \`scripts/prices.ts\`, each commit saying what differed. Its checks wait for an approval: select **Approve workflows to run**, and read their result before merging. Nothing merges it by itself."
fi
