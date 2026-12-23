import { describe, expect, test } from "bun:test";
import { FINE, type Fixtures, FLAGGED, flaggedBy, namedAs } from "./support.ts";

// The rules on how a program ends and how a status is made are read by Biome, which parses the code: `process` is only
// ever the object of a direct member access, no member of it that ends the program or sets its status is read outside
// cli/end-with.ts, no status is made from the prototype of `Exit` or `PassedThrough`, and no name is written with a
// unicode escape. The overrides of biome.json reach files by their path, so the fixtures are linted in a copy of the
// configuration (tests/support.ts). A fixture counts as flagged only by the message of the rule it tests.
// What Biome does not see, and the architecture test or the types hold: `process` imported from `node:process`, a class
// held under another name (`const E = Exit`), `globalThis` passed around.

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
