// A program that says the priority it was given, then starts one that does the same: `bun report-priority.ts <file> [<file of its child>]`.
import { writeFileSync } from "node:fs";
import { getPriority } from "node:os";

const [file = "", childFile] = process.argv.slice(2);
// The first thing it does: a priority set after the start would be seen too late, and a child of it would not have it.
writeFileSync(file, String(getPriority()));
if (childFile !== undefined) {
  await Bun.spawn([process.execPath, "--no-env-file", import.meta.path, childFile], {
    stdout: "ignore",
  }).exited;
}
