#!/bin/bash
# Installs Menisk and a profile on this machine.
#
#   ./setup.sh apply [--yes]    repo -> this machine (dry run unless --yes)
#   ./setup.sh capture          this machine -> repo (then review git diff and commit)
#   ./setup.sh doctor           what differs, what is missing
#
# manifest.tsv lists every item: <mode> <repo path> <machine path>
#   copy      file copied; @HOME@ and @WORKSPACE@ rendered on apply, put back on capture
#   link      folder symlinked (memory, skills): edits land in the repo directly
#   settings  a Claude settings.local.json: the repo holds everything but "env"; "env" comes from
#             secrets.local.json (never committed, mode 600), under the item's name
#   launchd   a launch agent plist, rendered then (re)loaded; skipped on a system that is not macOS
#   binary    a program compiled from its entry file: it needs no bun in PATH, and an edit of src/
#             reaches it on the next apply only
# Items are applied in order, and the first that fails stops the rest: what others need comes first.
# Nothing is overwritten without a copy in ~/.menisk-backup/<date>/ first.
set -euo pipefail
R=$(cd "$(dirname "$0")" && pwd -P)
[ -f "$R/config.env" ] && . "$R/config.env"
T=${WORKSPACE_ROOT:-$HOME}
PROFILE=${PROFILE:-}
[ -z "$PROFILE" ] || [ -f "$PROFILE/manifest.tsv" ] || { echo "setup: PROFILE=$PROFILE has no manifest.tsv" >&2; exit 2; }
SECRETS=${PROFILE:-$R}/secrets.local.json
BACKUP=$HOME/.menisk-backup/$(date +%Y%m%d-%H%M%S)
cmd=${1:-doctor}; yes=""; [ "${2:-}" = "--yes" ] && yes=1

expand() { sed -e "s#@HOME@#$HOME#g" -e "s#@WORKSPACE@#$T#g"; }
# Claude Code keys a project's folder (and its memory) on its path with "/" and "." turned into "-".
key() { echo "$1" | tr '/.' '--'; }
with_keys() { # @KEY:<folder>@ in a target, as Claude Code names that folder
  local path=$1
  while [[ $path =~ @KEY:([^@]+)@ ]]; do path=${path//"${BASH_REMATCH[0]}"/$(key "${BASH_REMATCH[1]}")}; done
  echo "$path"
}
render() { expand < "$1"; }
unrender() { # the workspace first, when there is one: its path starts with the home
  if [ "$T" = "$HOME" ]; then sed -e "s#$HOME#@HOME@#g" < "$1"; else sed -e "s#$T#@WORKSPACE@#g" -e "s#$HOME#@HOME@#g" < "$1"; fi
}

# Engine items (this repo), then the profile's (PROFILE, a local repo with its own manifest.tsv).
# Each line comes out as: mode, absolute source, absolute target.
items() {
  for base in "$R" ${PROFILE:+"$PROFILE"}; do
    grep -v -e '^#' -e '^$' "$base/manifest.tsv" | while IFS=$'\t' read -r mode src dst; do echo "$mode	$base/$src	$(with_keys "$(echo "$dst" | expand)")"; done
  done
}

# Only a Claude settings.local.json has secrets, and the engine alone installs none.
# No grep -q: it leaves at the first match, and pipefail then counts the broken pipe as "no".
secrets_missing() { [ ! -f "$SECRETS" ] && items | grep '^settings' >/dev/null; }

backup() { [ -e "$1" ] || [ -L "$1" ] || return 0; mkdir -p "$BACKUP$(dirname "$1")"; cp -pR "$1" "$BACKUP$1"; }
act() { if [ -n "$yes" ]; then "$@"; fi; }

# Older than its sources (a deleted file changes its folder), missing, or still the link it replaces.
outdated() { [ ! -f "$1" ] || [ -L "$1" ] || [ -n "$(find "$R/src" -newer "$1" -print -quit)" ]; }
# A job must see the variables of its caller, not the .env or the bunfig.toml of the folder it runs in.
# Split, the binary loads only the code of the command it runs: half the time of `menisk hook`.
compile() { bun build --compile --splitting --no-compile-autoload-dotenv --no-compile-autoload-bunfig "$1" --outfile "$2" >/dev/null; }
macos() { [ "$(uname -s)" = Darwin ]; }
# macOS kills a program whose signature does not match its content: signed there. Everywhere it is proven by running it.
prove() { { ! macos || { codesign --force --sign - "$1" 2>/dev/null && codesign -v "$1"; }; } && "$1" --help >/dev/null; }
# Built beside its target, then renamed into place: a build that fails changes nothing, and the jobs that run
# now keep the file they started from.
install_binary() {
  local built=$2.menisk.tmp
  if compile "$1" "$built" && prove "$built"; then mv "$built" "$2"; return; fi
  rm -f "$built"; echo "setup: $1 does not build or does not run, nothing after it is applied" >&2; return 1
}

settings_render() { # $1 base json, $2 secrets section name -> rendered json on stdout
  python3 - "$1" "$SECRETS" "$2" "$HOME" "$T" <<'PY'
import json, sys, os
base, secrets, name, home, t = sys.argv[1:]
d = json.loads(open(base).read().replace('@WORKSPACE@', t).replace('@HOME@', home))
env = json.load(open(secrets)).get(name, {}) if os.path.exists(secrets) else {}
if env: d = {'env': env, **d}
print(json.dumps(d, indent=2, ensure_ascii=False))
PY
}

case "$cmd" in
apply)
  [ -n "$yes" ] || echo "Dry run: nothing changes. Run ./setup.sh apply --yes to apply."
  items | while IFS=$'\t' read -r mode src dst; do
    case "$mode" in
      copy)
        if [ -f "$dst" ] && render "$src" | cmp -s - "$dst"; then continue; fi
        echo "copy     $src -> $dst"
        act backup "$dst"; act mkdir -p "$(dirname "$dst")"
        if [ -n "$yes" ]; then render "$src" > "$dst.menisk.tmp"; [ -x "$src" ] && chmod +x "$dst.menisk.tmp"; mv "$dst.menisk.tmp" "$dst"; fi ;;
      link)
        [ "$(readlink "$dst" 2>/dev/null)" = "$src" ] && continue
        echo "link     $dst -> $src"
        if [ -d "$dst" ] && [ ! -L "$dst" ]; then
          # A live folder that is not ours yet: its files join the repo copy (repo wins on a clash).
          act backup "$dst"
          if [ -n "$yes" ]; then
            mkdir -p "$src"; cp -pRn "$dst"/. "$src"/ || true
            # A name that clashes stays as the repo has it; a file that was not copied must not be lost.
            missing=$(cd "$dst" && find . -mindepth 1 | while IFS= read -r name; do [ -e "$src/$name" ] || [ -L "$src/$name" ] || echo "$name"; done)
            [ -z "$missing" ] || { echo "setup: not copied to $src, so $dst stays: $missing" >&2; exit 1; }
            rm -rf "$dst"
          fi
        fi
        act mkdir -p "$(dirname "$dst")"; act ln -sfn "$src" "$dst" ;;
      settings)
        name=$(basename "$src" .json)
        if [ -f "$dst" ] && settings_render "$src" "$name" | python3 -c "import json,sys; a=json.load(sys.stdin); b=json.load(open('$dst')); sys.exit(0 if a==b else 1)"; then continue; fi
        echo "settings $src -> $dst"
        act backup "$dst"; act mkdir -p "$(dirname "$dst")"
        if [ -n "$yes" ]; then (umask 077; settings_render "$src" "$name" > "$dst.menisk.tmp"); mv "$dst.menisk.tmp" "$dst"; fi ;;
      launchd)
        label=$(basename "$dst" .plist)
        macos || { echo "skipped  $label (launchd is macOS only)"; continue; }
        if [ -f "$dst" ] && render "$src" | cmp -s - "$dst"; then continue; fi
        echo "launchd  $label"
        act backup "$dst"
        if [ -n "$yes" ]; then
          render "$src" > "$dst"
          launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
          launchctl bootstrap "gui/$(id -u)" "$dst"
        fi ;;
      binary)
        outdated "$dst" || continue
        echo "binary   $src -> $dst"
        act backup "$dst"; act mkdir -p "$(dirname "$dst")"
        act install_binary "$src" "$dst" ;;
    esac
  done
  if secrets_missing; then echo "note: $SECRETS is missing: copy it from your other machine (never commit it)."; fi
  [ -n "$yes" ] && [ -d "$BACKUP" ] && echo "previous files saved in $BACKUP"
  exit 0 ;;

capture)
  items | while IFS=$'\t' read -r mode src dst; do
    case "$mode" in
      copy) [ -f "$dst" ] || continue
            unrender "$dst" | cmp -s - "$src" 2>/dev/null && continue
            echo "captured ${src#$HOME/}"; mkdir -p "$(dirname "$src")"; unrender "$dst" > "$src"; [ -x "$dst" ] && chmod +x "$src" || true ;;
      settings)
        [ -f "$dst" ] || continue
        python3 - "$dst" "$src" "$SECRETS" "$(basename "$src" .json)" "$HOME" "$T" <<'PY'
import json, sys, os
live, base, secrets, name, home, t = sys.argv[1:]
d = json.load(open(live))
env = d.pop('env', {})
# A permission rule that carries a token (a one-off curl with a header) never enters the repo.
import re
vals = [v for v in env.values() if isinstance(v, str) and len(v) >= 8]
leaks = lambda r: re.search(r'Bearer [A-Za-z0-9._-]{20}|sk-ant-|sk_live_|xox[pb]-', r) or any(v in r for v in vals)
for k in ('allow', 'deny', 'ask'):
    if k in d.get('permissions', {}):
        d['permissions'][k] = [r for r in d['permissions'][k] if not leaks(r)]
text = json.dumps(d, indent=2, ensure_ascii=False).replace(t, '@WORKSPACE@').replace(home, '@HOME@') + '\n'
old = open(base).read() if os.path.exists(base) else ''
if text != old:
    open(base, 'w').write(text); print('captured', os.path.relpath(base))
s = json.load(open(secrets)) if os.path.exists(secrets) else {}
if s.get(name) != env:
    s[name] = env
    fd = os.open(secrets, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f: json.dump(s, f, indent=2)
    print('captured secrets of', name, '(%d keys, local only)' % len(env))
PY
        ;;
      launchd) [ -f "$dst" ] || continue
            unrender "$dst" | cmp -s - "$src" 2>/dev/null || { echo "captured ${src#$HOME/}"; unrender "$dst" > "$src"; } ;;
    esac
  done
  echo "review: git -C $R diff --stat${PROFILE:+ and git -C $PROFILE diff --stat}" ;;

doctor)
  bad=0
  items | while IFS=$'\t' read -r mode src dst; do
    case "$mode" in
      copy|launchd)
         [ "$mode" = launchd ] && ! macos && continue
         if [ "$mode" = launchd ] && ! launchctl print "gui/$(id -u)/$(basename "$dst" .plist)" >/dev/null 2>&1; then echo "JOB NOT LOADED $(basename "$dst" .plist)"; fi
         if [ ! -f "$dst" ]; then echo "MISSING  $dst"; elif ! render "$src" | cmp -s - "$dst"; then echo "DIFFERS  $dst (apply, or capture if the machine is right)"; fi ;;
      link) [ "$(readlink "$dst" 2>/dev/null)" = "$src" ] || echo "NOT LINKED $dst" ;;
      settings) [ -f "$dst" ] || echo "MISSING  $dst" ;;
      binary) if [ ! -e "$dst" ]; then echo "MISSING  $dst"; elif outdated "$dst"; then echo "OUTDATED $dst (older than its sources: apply)"; fi ;;
    esac
  done
  need() { command -v "$1" >/dev/null || echo "TOOL MISSING $1 ($2)"; }
  if macos; then
    need bun "brew bundle --file $R/Brewfile"
    # git and python3 always exist: without the developer tools, they only offer to install them.
    xcode-select -p >/dev/null 2>&1 || echo "TOOLS MISSING git and python3 (xcode-select --install)"
  else
    need bun "https://bun.sh"
    need git "your package manager"
    need python3 "your package manager"
  fi
  need claude "https://claude.com/claude-code"
  # The hook tells agents to call menisk by its name.
  command -v menisk >/dev/null || echo "NOT IN PATH menisk (add $HOME/.local/bin to PATH in your shell profile)"
  if secrets_missing; then echo "SECRETS MISSING $SECRETS"; fi
  echo "doctor done (no line above = all in place)" ;;
*) sed -n '2,9p' "$0"; exit 2 ;;
esac
