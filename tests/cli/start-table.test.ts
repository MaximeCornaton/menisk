import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { onWindows } from "../platform.ts";
import { TestMachine } from "./machine.ts";

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine();
});
afterEach(() => machine.stop());

/** What `menisk run` gives of a program: its status, its output and the line of its errors. */
interface Start {
  code: number;
  output: string;
  errors: RegExp;
}

/** The status `nice` gives of a program that is there and may not be run: it passes through, as any command's. */
const NICE_NOT_EXECUTABLE = 126;
/** What `nice` says of a program it finds and may not run: BSD, GNU and uutils each spell it their own way. */
const REFUSED_BY_NICE: Start = {
  code: NICE_NOT_EXECUTABLE,
  output: "",
  errors: /^\S*nice: .*marker.*Permission denied.*\n$/,
};
/** What `menisk run` says of a program that Windows does not start. */
const REFUSED_BY_WINDOWS: Start = {
  code: EXIT_CODES.notFound,
  output: "",
  errors: /^menisk: .+\n$/,
};

/**
 * The starts whose result a system decides, so that no change moves one unseen. A program that is not there and the
 * status of a command are held by run.test.ts.
 */
const STARTS: Record<string, { make: (program: string) => void; posix: Start }> = {
  "a file that may not be run": {
    make: (program) => writeFileSync(program, "x\n", { mode: 0o644 }),
    posix: REFUSED_BY_NICE,
  },
  "a folder": { make: (program) => mkdirSync(program), posix: REFUSED_BY_NICE },
  "a script with no #!": {
    make: (program) => writeFileSync(program, "echo ran\n", { mode: 0o755 }),
    posix: { code: EXIT_CODES.passed, output: "ran\n", errors: /^$/ },
  },
};

describe.each(Object.entries(STARTS))("a program that is %s", (_, { make, posix }) => {
  test("is started, or refused, as this system does", async () => {
    make(join(machine.repository, "marker"));
    const expected = onWindows ? REFUSED_BY_WINDOWS : posix;
    const { code, output, errors } = await machine.result(machine.menisk("run", "--", "./marker"));
    expect({ code, output }).toEqual({ code: expected.code, output: expected.output });
    expect(errors).toMatch(expected.errors);
  });
});
