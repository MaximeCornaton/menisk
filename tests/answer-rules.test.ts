import { expect, test } from "bun:test";
import { FINE, type Fixtures, FLAGGED, flaggedBy, namedAs } from "./support.ts";

// The rule on who writes on the two outputs of the program (biome/no-own-answer.grit), read by Biome over src/
// (biome.json). Not tried, by name, as for the rules on how a program ends (tests/exit-rules.test.ts): a stream under
// another name than `stdout` or `stderr`, destructured or in brackets, `pipe(process.stdout)`, `createWriteStream` or
// `openSync` on a descriptor, the descriptor in a name, the calls of `fs` that wait for nothing under another name than
// `fs` or their own (`promises` included), and "/dev/stdout". Review is their guard.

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
  "src/sync-of-other-name.ts": [
    FLAGGED,
    'import nodeFs from "node:fs";\nnodeFs.writeSync(2, "x");',
  ],
  "src/descriptor.ts": [FLAGGED, 'import { write } from "node:fs";\nwrite(1, "x", () => {});'],
  "src/global-console.ts": [FLAGGED, 'globalThis.console.log("x");'],
  "src/cli/answer.ts": [FINE, 'process.stdout.write("x");'],
  "src/cli/terminal/writer.ts": [FINE, 'import { writeSync } from "node:fs";\nwriteSync(1, "x");'],
  "src/sync-append-of-fs.ts": [FLAGGED, 'import fs from "node:fs";\nfs.appendFileSync(1, "x");'],
  "src/sync-file-of-fs.ts": [FLAGGED, 'import fs from "node:fs";\nfs.writeFileSync(1, "x");'],
  "src/late-file.ts": [
    FLAGGED,
    'import { writeFile } from "node:fs";\nwriteFile(1, "x", () => {});',
  ],
  "src/late-append.ts": [
    FLAGGED,
    'import { appendFile } from "node:fs";\nappendFile(1, "x", () => {});',
  ],
  "src/pieces.ts": [
    FLAGGED,
    'import { writevSync } from "node:fs";\nwritevSync(1, [Buffer.from("x")]);',
  ],
  "src/stream-descriptor.ts": [
    FLAGGED,
    'import { writeSync } from "node:fs";\nwriteSync(process.stdout.fd, "x");',
  ],
  "src/global-stream.ts": [FLAGGED, 'globalThis.process.stdout.write("x");'],
  "src/bun-file-options.ts": [FLAGGED, "export const out = Bun.file(1, {});"],
  "src/error.ts": [FLAGGED, 'console.error("x");'],
  "src/error-passed.ts": [FLAGGED, "export const say = console.error;"],
  "src/error-stream.ts": [FLAGGED, 'process.stderr.write("x");'],
  "src/error-facts.ts": [FLAGGED, "export const a = process.stderr.isTTY;"],
  "src/error-named.ts": [FLAGGED, 'export const a = (stderr: Bun.FileSink) => stderr.write("x");'],
  "src/error-global.ts": [FLAGGED, 'globalThis.process.stderr.write("x");'],
  "src/error-bun.ts": [FLAGGED, 'await Bun.write(Bun.stderr, "x");'],
  "src/error-bun-file.ts": [FLAGGED, "export const out = Bun.file(2);"],
  "src/error-sync.ts": [FLAGGED, 'import { writeSync } from "node:fs";\nwriteSync(2, "x");'],
  "src/cli/messages.ts": [FINE, 'console.error("x");'],
  "src/other-write.ts": [
    FINE,
    "export const a = (sink: { write: (n: number) => void }) => sink.write(1);",
  ],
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

test("only cli/answer.ts writes on the standard output, and only cli/messages.ts on the standard error", () => {
  expect(flaggedBy("no-own-answer.grit", ANSWER_FIXTURES)).toEqual(
    namedAs(ANSWER_FIXTURES, FLAGGED),
  );
});
