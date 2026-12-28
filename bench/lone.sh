#!/bin/sh
# One round of bench/lone.ts, with the three programs it compares. It ends green, so that no run sends a mail.
# lone.sh <folder> <file> <round>
set -u
folder=$1
# One change each, in a copy of the sources: the commit under test is not touched.
variant() {
  name=$1 file=$2 from=$3 to=$4
  copy=$(mktemp -d)
  cp -R . "$copy" && (
    cd "$copy" && grep -qF "$from" "$file" && sed -i "s|$from|$to|" "$file" && grep -qF "$to" "$file" &&
      bun run build --outfile "$folder/$name"
  )
}
sh bench/setup.sh "$folder" &&
  variant menisk-cores src/domain/machine.ts "Math.round(Math.sqrt(cores))" "cores" &&
  variant menisk-looks src/app/supervise.ts "SAMPLE = 250" "SAMPLE = 2000" &&
  bun bench/prepare.ts "$folder" &&
  bun bench/lone.ts --round "$3" --root "$folder" --out "$2" || echo "void" >>"$GITHUB_STEP_SUMMARY"
exit 0
