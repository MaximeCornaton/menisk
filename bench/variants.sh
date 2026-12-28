#!/bin/sh
# Builds what is compared into one folder: Menisk as it is on this branch, the last release, and Menisk with no limit on
# the workers of a test runner either. variants.sh <folder>
set -eu
folder=$1
RELEASE=v0.13.1
# One change of one line in a copy of the sources: what is under test on this branch is not touched.
change() {
  file=$1 from=$2 to=$3
  FROM=$from TO=$to bun -e '
    const file = process.argv.at(-1), { FROM, TO } = process.env, text = await Bun.file(file).text();
    if (text.split(FROM).length !== 2) throw new Error(`not once in ${file}: ${FROM}`);
    await Bun.write(file, text.replace(FROM, () => TO));
  ' "$file"
}
copy() {
  copied=$(mktemp -d) &&
    cp -R . "$copied" &&
    cd "$copied"
}
released() {
  copied=$(mktemp -d) &&
    git fetch -q --depth 1 origin tag "$RELEASE" &&
    git archive "$RELEASE" | tar -x -C "$copied" &&
    cd "$copied" &&
    bun install --frozen-lockfile
}
all_workers() {
  change src/app/run-job.ts "capacity ? limitedEnvironment(env, capacity) : env" "env" &&
    change src/app/run-job.ts "capacity ? limitedCommand(normal, capacity) : [...normal.raw]" "[...normal.raw]"
}
build() { bun run build --outfile "$folder/$1"; }

sh bench/setup.sh "$folder"
(released && build menisk-release)
(copy && all_workers && build menisk-workers)
