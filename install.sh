#!/bin/sh
# Installs Menisk for this machine: the program from the latest release, its checksum checked, in
# ~/.local/bin, then `menisk install`. Running it again updates. Nothing needs more than curl and the system.
#
#   curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh
#
# Everything is a function and the last line starts it: a download cut short runs nothing.
set -eu

# The tests of this script point MENISK_BASE_URL at a folder of their own.
BASE=${MENISK_BASE_URL:-https://github.com/MaximeCornaton/menisk/releases/latest/download}
# Only https, redirects included, unless the tests give a folder of their own.
if [ -n "${MENISK_BASE_URL:-}" ]; then PROTOCOLS='=https,file'; else PROTOCOLS='=https'; fi

download() {
  curl -fsSL --proto "$PROTOCOLS" --proto-redir '=https' -o "$2" "$1"
}

fail() {
  echo "menisk install: $1" >&2
  exit 1
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

main() {
  case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; *) os= ;; esac
  case "$(uname -m)" in arm64 | aarch64) cpu=arm64 ;; x86_64 | amd64) cpu=x64 ;; *) cpu= ;; esac
  [ -n "$os" ] && [ -n "$cpu" ] ||
    fail "there is no program for $(uname -s) $(uname -m): Menisk runs on macOS and Linux, on arm64 and x64, and on Windows inside WSL2"
  command -v curl >/dev/null 2>&1 || fail "curl is needed to download the program"
  asset=menisk-$os-$cpu

  # Downloaded beside its place, so that the last step is a rename on the same disk.
  dir=$HOME/.local/bin
  mkdir -p "$dir"
  [ ! -d "$dir/menisk" ] || fail "$dir/menisk is a folder: move it away, then run this again"
  work=$(mktemp -d "$dir/.menisk.XXXXXX")
  trap 'rm -rf "$work"' EXIT
  trap 'exit 1' HUP INT TERM

  download "$BASE/$asset" "$work/menisk" || fail "could not download $BASE/$asset"
  download "$BASE/SHA256SUMS" "$work/SHA256SUMS" || fail "could not download $BASE/SHA256SUMS"
  want=$(awk -v name="$asset" '$2 == name || $2 == "*" name { print $1 }' "$work/SHA256SUMS")
  [ -n "$want" ] || fail "SHA256SUMS does not list $asset"
  [ "$(sha256 "$work/menisk")" = "$want" ] || fail "the checksum of $asset is not the one published: nothing was installed"

  chmod 755 "$work/menisk"
  version=$("$work/menisk" --version 2>/dev/null) || fail "$asset does not run on this system: nothing was installed"
  mv -f "$work/menisk" "$dir/menisk"
  echo "$version ($os $cpu, checksum verified) is in ~/.local/bin"
  "$dir/menisk" install
}

main "$@"
