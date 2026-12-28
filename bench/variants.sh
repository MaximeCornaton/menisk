#!/bin/sh
# Builds Menisk and the ways of giving a command its cores that are compared, into one folder: variants.sh <folder>
set -eu
folder=$1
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
free_threads() {
  change src/domain/workers.ts "  RAYON_NUM_THREADS: String(threads)," "" &&
    change src/domain/workers.ts "  GOMAXPROCS: String(threads)," ""
}
no_limit() {
  change src/app/run-job.ts "capacity ? limitedEnvironment(env, capacity) : env" "env" &&
    change src/app/run-job.ts "capacity ? limitedCommand(normal, capacity) : [...normal.raw]" "[...normal.raw]"
}
rare_looks() { change src/app/supervise.ts "SAMPLE = 250" "SAMPLE = 2000"; }
# What the kernel gives back before it kills: all the pages of files and the freed part of its own tables, as in the
# memory "available" of the whole machine.
whole_room() {
  change src/adapters/linux/parse.ts "  const found = text.match(/^inactive_file (\\d+)\$/m)?.[1];
  return found === undefined ? undefined : Number(found);" \
    "  return [...text.matchAll(/^(?:inactive_file|active_file|slab_reclaimable) (\\d+)\$/gm)].reduce((sum, [, bytes]) => sum + Number(bytes), 0);"
}
build() { bun run build --outfile "$folder/$1"; }

sh bench/setup.sh "$folder"
(copy && free_threads && build menisk-threads)
(copy && no_limit && build menisk-free)
(copy && no_limit && rare_looks && build menisk-free-looks)
(copy && no_limit && rare_looks && whole_room && build menisk-free-looks-room)
