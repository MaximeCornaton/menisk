#!/usr/bin/env bash
# The whole check inside WSL2, from the folder that Windows checked out: a copy of its commit, on the disk of Linux.
set -euo pipefail
# Without it, a missing snapshot is written, and the check passes on what nobody read.
: "${CI:?is not told by Windows: see WSLENV in check.yml}"
# The PATH of Windows comes along otherwise, with its own programs.
export PATH="$HOME/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
from=$PWD
curl -fsSL https://bun.sh/install | bash -s "bun-v$(cat .bun-version)"
git config --global --add safe.directory '*'
git clone --quiet "$from" "$HOME/menisk"
cd "$HOME/menisk"
bun install --frozen-lockfile
bun run check
