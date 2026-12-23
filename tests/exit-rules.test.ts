import { describe, expect, test } from "bun:test";
import { FINE, type Fixtures, FLAGGED, flaggedBy, namedAs } from "./support.ts";

// THE THREAT MODEL of the rules on how a program ends and how a status is made, written here once; the four plugins in
// biome/ (no-loose-process, no-exit-place, no-exit-prototype, no-escaped-identifier) and the exit rules of
// tests/architecture.test.ts point to this header.
//
// The guards catch honest mistakes: a bare number or a table value written as an end, a status compared to 0, an exit
// or an exit status set outside cli/end-with.ts, a value import of PassedThrough outside its readers, an Exit or an
// Entry built by hand, a wrong table. They do not try to stop code written to fool them: JavaScript has no end of such
// forms, and review is their guard. Not tried, by name:
// - dynamic code beyond the one refused in the architecture test (`Function(...)`, `eval`), and reflection:
//   `Reflect.get(Exit, "prototype")`, `Reflect.construct`, `Object.getPrototypeOf(x).constructor` (they reach a private
//   constructor, and the converter takes the integer they give);
// - rewriting what is not frozen, and a class held under another name (`const E = Exit`, `import { Exit as E }`),
//   `globalThis` passed around;
// - names written to hide: a template key `Exit[`prototype`]`, a computed key `const { ["prototype"]: p } = Exit`, an
//   escaped key in a string;
// - a comment shaped as code, and a quoted unicode escape in a string;
// - `process.kill(process.pid, "SIGKILL")`: `kill` is used on other pids, and the end of a process by a signal is a
//   status nobody writes: the guard's SIGKILL of its group (137, adapters/posix/guard.ts and sessions.ts), an uncaught
//   rejection (1), a signal to a process with no handler (128 + n);
// - `process` imported from `node:process` is refused by the architecture test, not by Biome.
//
// The rules are read by Biome, which parses the code. The overrides of biome.json reach files by their path, so the
// fixtures are linted in a copy of the configuration (tests/support.ts). A fixture counts as flagged only by the
// message of the rule it tests.

const PROCESS_FIXTURES: Fixtures = {
  "src/argument.ts": [FLAGGED, "declare const end: (p: unknown) => void;\nend(process);"],
  "src/in-an-object.ts": [FLAGGED, "export const a = ({ p: process }).p.pid;"],
  "src/assign-into.ts": [FLAGGED, "Object.assign(process, { exitCode: 5 });"],
  "src/reflect-set.ts": [FLAGGED, 'Reflect.set(process, "exitCode", 6);'],
  "src/alias.ts": [FLAGGED, "export const p = process;"],
  "src/optional.ts": [FLAGGED, "export const a = process?.pid;"],
  "src/optional-on-two-lines.ts": [FLAGGED, "export const a = process\n  ?.pid;"],
  "src/brackets.ts": [FLAGGED, 'export const a = process["pid"];'],
  "src/brackets-assigned.ts": [FLAGGED, 'process["exitCode"] = 1;'],
  "src/destructured.ts": [FLAGGED, "export const { stdin } = process;"],
  "src/destructured-exit.ts": [FLAGGED, "export const { exit } = process;"],
  "src/global-this.ts": [FLAGGED, "export const a = globalThis.process;"],
  "src/global-this-brackets.ts": [FLAGGED, 'export const a = globalThis["process"];'],
  "src/shorthand.ts": [FLAGGED, "export const a = { process };"],
  "src/self.ts": [FLAGGED, "export const a = self.process;"],
  "src/function-argument.ts": [FLAGGED, "export const a = [1].map(process);"],
  "src/negated.ts": [FLAGGED, "export const a = !process;"],
  "src/voided.ts": [FLAGGED, "export const a = void process;"],
  "src/typeof-env.ts": [FINE, "export type E = typeof process.env;"],
  "src/typeof-value.ts": [FINE, "export const a = typeof process;"],
  "src/typeof-value-env.ts": [FINE, "export const a = typeof process.env;"],
  "src/field.ts": [FINE, "export interface Row { process: number }"],
  "src/class-field.ts": [FINE, "export class Row { process = 1; }"],
  "src/key.ts": [FINE, "export const a = { process: 1 };"],
  "src/key-quoted.ts": [FINE, 'export const a = { "process": 1 };'],
  "src/row-member.ts": [FINE, "export const a = (row: { process: number }) => row.process;"],
  "src/parameter.ts": [FINE, "export const a = (process: { pid: number }) => process.pid;"],
  "src/member.ts": [FINE, "export const a = process.pid;"],
  "src/member-chain.ts": [FINE, "export const a = process.stdout.isTTY;"],
  "src/member-call.ts": [FINE, "export const a = process.kill(1, 0);"],
  "src/member-assigned.ts": [FINE, "process.title = 'x';"],
  "src/word.ts": [FINE, 'export const a = "process";'],
  "src/comment.ts": [FINE, "// the process: process?.x\nexport const a = 1;"],
};

const EXIT_PLACE_FIXTURES: Fixtures = {
  "src/exit.ts": [FLAGGED, "process.exit(1);"],
  "src/exit-code.ts": [FLAGGED, "process.exitCode = 1;"],
  "src/exit-code-read.ts": [FLAGGED, "export const a = process.exitCode;"],
  "src/really-exit.ts": [FLAGGED, "process.reallyExit(1);"],
  "src/abort.ts": [FLAGGED, "process.abort();"],
  "src/cli/end-with.ts": [FINE, "process.exit(1);\nprocess.exitCode = 1;"],
  "src/other-exit.ts": [FINE, "export const a = (r: { exit: () => void }) => r.exit();"],
  "src/pid.ts": [FINE, "export const a = process.pid;"],
};

const PROTOTYPE_FIXTURES: Fixtures = {
  "src/exit-member.ts": [FLAGGED, "export const a = Exit.prototype;"],
  "src/exit-optional.ts": [FLAGGED, "export const a = Exit?.prototype;"],
  "src/exit-brackets.ts": [FLAGGED, 'export const a = Exit["prototype"];'],
  "src/exit-destructured.ts": [FLAGGED, "export const { prototype } = Exit;"],
  "src/exit-destructured-renamed.ts": [FLAGGED, "export const { prototype: p } = Exit;"],
  "src/passed-member.ts": [FLAGGED, "export const a = PassedThrough.prototype;"],
  "src/passed-optional.ts": [FLAGGED, "export const a = PassedThrough?.prototype;"],
  "src/passed-brackets.ts": [FLAGGED, 'export const a = PassedThrough["prototype"];'],
  "src/passed-destructured.ts": [FLAGGED, "export const { prototype } = PassedThrough;"],
  "src/other-class.ts": [FINE, "export const a = Map.prototype;"],
  "src/factory.ts": [FINE, "export const a = Exit.run;"],
};

const ESCAPE_FIXTURES: Fixtures = {
  "src/reference.ts": [FLAGGED, "\\u0070rocess.exit(3);"],
  "src/reference-in-a-word.ts": [FLAGGED, "export const a = proc\\u0065ss.pid;"],
  "src/binding.ts": [FLAGGED, "export const \\u0061bc = 1;"],
  "src/member.ts": [FLAGGED, "export const a = process.\\u0070id;"],
  "src/key.ts": [FLAGGED, "export const a = { \\u0061bc: 1 };"],
  "src/string.ts": [FINE, 'export const a = "\\u001b[0m";'],
  "src/key-quoted.ts": [FINE, 'export const a = { "\\u001b[A": "up" };'],
  "src/template.ts": [FINE, "export const a = `\\u001b`;"],
  "src/regex.ts": [FINE, "export const a = /\\u001b/;"],
  "src/plain.ts": [FINE, "export const a = 1;"],
};

describe("the rules on the end of the program, read by Biome", () => {
  test("process is only the object of a direct member access", () => {
    expect(flaggedBy("no-loose-process.grit", PROCESS_FIXTURES)).toEqual(
      namedAs(PROCESS_FIXTURES, FLAGGED),
    );
  });

  test("no member of process ends the program or sets its status, but in cli/end-with.ts", () => {
    expect(flaggedBy("no-exit-place.grit", EXIT_PLACE_FIXTURES)).toEqual(
      namedAs(EXIT_PLACE_FIXTURES, FLAGGED),
    );
  });

  test("no status is made from the prototype of Exit or PassedThrough", () => {
    expect(flaggedBy("no-exit-prototype.grit", PROTOTYPE_FIXTURES)).toEqual(
      namedAs(PROTOTYPE_FIXTURES, FLAGGED),
    );
  });

  test("no identifier is written with a unicode escape", () => {
    expect(flaggedBy("no-escaped-identifier.grit", ESCAPE_FIXTURES)).toEqual(
      namedAs(ESCAPE_FIXTURES, FLAGGED),
    );
  });

  test("a fixture flagged by another rule does not count for the rule under test", () => {
    const fixtures: Fixtures = { "src/exit.ts": [FINE, "process.exit(1);"] };
    expect(flaggedBy("no-exit-place.grit", fixtures)).toEqual(["src/exit.ts"]);
    expect(flaggedBy("no-loose-process.grit", fixtures)).toEqual([]);
    expect(flaggedBy("no-exit-prototype.grit", fixtures)).toEqual([]);
    expect(flaggedBy("no-escaped-identifier.grit", fixtures)).toEqual([]);
  });
});
