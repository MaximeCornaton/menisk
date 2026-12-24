// Writes the next version in every file that says it: `bun run release 1.2.3`. What it changes is read, committed and
// tagged by a person; the tag builds the programs (`.github/workflows/release.yml`).
// Not part of the program.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { releasedFiles } from "./release-files.ts";

const at = (file: string) => join(import.meta.dir, "..", file);

const [next = ""] = process.argv.slice(2);
for (const [file, text] of releasedFiles((name) => readFileSync(at(name), "utf8"), next)) {
  writeFileSync(at(file), text);
  console.log(`${file} says ${next}`);
}
