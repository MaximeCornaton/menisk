import { expect, test } from "bun:test";
import { FINE, type Fixtures, FLAGGED, flaggedBy, namedAs } from "./support.ts";

// The rule on who writes the answer of a command (biome/no-own-answer.grit), read by Biome over src/ (biome.json).
// Not tried, by name, as for the rules on how a program ends (tests/exit-rules.test.ts): the stream under another name
// than `stdout`, destructured or in brackets, `pipe(process.stdout)`, `createWriteStream` on the descriptor 1, and
// "/dev/stdout". Review is their guard.

const ANSWER_FIXTURES: Fixtures = {
  "src/log.ts": [FLAGGED, 'console.log("x");'],
  "src/info.ts": [FLAGGED, 'console.info("x");'],
  "src/console-brackets.ts": [FLAGGED, 'console["log"]("x");'],
  "src/console-passed.ts": [FLAGGED, "export const say = { out: console };"],
  "src/console-destructured.ts": [FLAGGED, "export const { log } = console;"],
  "src/log-passed.ts": [FLAGGED, "export const say = console.log;"],
  "src/stream.ts": [FLAGGED, 'process.stdout.write("x");'],
  "src/stream-end.ts": [FLAGGED, 'process.stdout.end("x");'],
  "src/stream-named.ts": [FLAGGED, 'const stdout = process.stdout;\nstdout.write("x");'],
  "src/bun-write.ts": [FLAGGED, 'await Bun.write(Bun.stdout, "x");'],
  "src/bun-writer.ts": [FLAGGED, "export const out = Bun.stdout.writer();"],
  "src/bun-file.ts": [FLAGGED, 'await Bun.write(Bun.file(1), "x");'],
  "src/sync.ts": [FLAGGED, 'import { writeSync } from "node:fs";\nwriteSync(1, "x");'],
  "src/sync-file.ts": [FLAGGED, 'import { writeFileSync } from "node:fs";\nwriteFileSync(1, "x");'],
  "src/sync-append.ts": [
    FLAGGED,
    'import { appendFileSync } from "node:fs";\nappendFileSync(1, "x");',
  ],
  "src/sync-of-fs.ts": [FLAGGED, 'import fs from "node:fs";\nfs.writeSync(1, "x");'],
  "src/descriptor.ts": [FLAGGED, 'import { write } from "node:fs";\nwrite(1, "x", () => {});'],
  "src/global-console.ts": [FLAGGED, 'globalThis.console.log("x");'],
  "src/cli/answer.ts": [FINE, 'process.stdout.write("x");'],
  "src/cli/terminal/writer.ts": [FINE, 'import { writeSync } from "node:fs";\nwriteSync(1, "x");'],
  "src/error.ts": [FINE, 'console.error("x");'],
  "src/facts.ts": [FINE, "export const a = [process.stdout.isTTY, process.stdout.columns];"],
  "src/resize.ts": [FINE, 'const stdout = process.stdout;\nstdout.off("resize", () => {});'],
  "src/child.ts": [FINE, 'export const a = Bun.spawn(["ls"], { stdout: "pipe" }).stdout;'],
  "src/other-fd.ts": [
    FINE,
    'import { writeSync } from "node:fs";\nexport const a = (fd: number) => writeSync(fd, "x");',
  ],
  "src/word.ts": [FINE, '// console.log("x")\nexport const a = "console.log";'],
  "scripts/log.ts": [FINE, 'console.log("x");'],
};

test("only cli/answer.ts writes an answer on the standard output", () => {
  expect(flaggedBy("no-own-answer.grit", ANSWER_FIXTURES)).toEqual(
    namedAs(ANSWER_FIXTURES, FLAGGED),
  );
});
