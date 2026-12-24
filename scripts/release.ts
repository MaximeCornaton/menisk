// Writes the next version in every file that shows it: `bun run release 1.2.3`. A person reads what it changed, commits
// and tags it; the tag builds the programs (`.github/workflows/release.yml`).
// Not part of the program.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Refusal, refusing } from "./refusal.ts";
import { releasedFiles } from "./release-files.ts";

const at = (file: string) => join(import.meta.dir, "..", file);

await refusing(() => {
  const [next, ...others] = process.argv.slice(2);
  if (next === undefined || others.length > 0) throw new Refusal("bun run release <version>");
  for (const [file, text] of releasedFiles((name) => readFileSync(at(name), "utf8"), next)) {
    writeFileSync(at(file), text);
    console.log(`${file} is ready for ${next}`);
  }
});
