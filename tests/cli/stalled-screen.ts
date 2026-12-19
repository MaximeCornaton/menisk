/**
 * A live screen of big frames, for the test of a terminal that stops taking output. It counts its readings in
 * the file it is given, which the terminal cannot stall.
 */
import { appendFileSync } from "node:fs";
import { showLive } from "../../src/cli/terminal/screen.ts";

const [counts] = process.argv.slice(2);
let reading = 0;

const code = await showLive(
  {
    look: () => {
      reading++;
      appendFileSync(counts as string, "x");
    },
    // Each frame differs from the one before and is far bigger than what a terminal buffers.
    lines: (columns, rows) =>
      Array.from({ length: rows }, (_, row) => `${reading} ${String(row).repeat(columns)}`),
    last: () => "done",
  },
  { every: 20, suspend: () => {} },
);
process.exitCode = code;
