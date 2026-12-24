import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HIDDEN_FORMS, MARKER } from "../secret-forms.ts";
import { MAIN, TestMachine } from "./machine.ts";

/**
 * One form of each program: the rows of the rule prove that every form is hidden (`tests/domain/redaction.test.ts`), and
 * this run proves that none stays once the commands have ended (`secret-refusal.test.ts` looks while they live). All
 * the forms took up to 92 s on a machine of the CI.
 */
const FORMS = HIDDEN_FORMS.filter(
  ({ command: [program] }, index) =>
    HIDDEN_FORMS.findIndex(({ command }) => command[0] === program) === index,
);
/** Every line is a job of its own, small, so that it is stored and starts at once. */
const RULES = [{ class: "form", why: "w", match: ".", cost: 0.1, timeout: 5, cached: false }];
const AT_ONCE = 8;

/** Menisk asks git of the repository itself: only the one command of the forms that would leave the machine is kept back. */
const stubOf = (program: string): string =>
  program === "git"
    ? `#!/bin/sh\n[ "$1" = clone ] || exec ${Bun.which("git")} "$@"\n`
    : "#!/bin/sh\nexit 0\n";

let machine: TestMachine;
/** Outside of the home: the programs of the forms, which do nothing, so that no line reaches a real one. */
let stubs: string;
beforeEach(() => {
  machine = new TestMachine(RULES);
  stubs = mkdtempSync(join(tmpdir(), "menisk-stubs-"));
  for (const {
    command: [program = ""],
  } of FORMS)
    writeFileSync(join(stubs, program), stubOf(program), { mode: 0o755 });
});
afterEach(async () => {
  await machine.stop();
  rmSync(stubs, { recursive: true, force: true });
});

test("no secret is kept in any file of the home, shown by a command, or said on stderr", async () => {
  const env = { PATH: `${stubs}:${process.env.PATH}` };
  const told: string[] = [];
  const read = async (args: string[]) => {
    const result = await machine.result(machine.start([MAIN, ...args], { env }));
    told.push(result.errors);
    return result;
  };
  for (let from = 0; from < FORMS.length; from += AT_ONCE) {
    // A form whose first word is no program a system can start may end badly: what counts is what was kept.
    await Promise.all(
      FORMS.slice(from, from + AT_ONCE).map(({ command }) => read(["run", "--", ...command])),
    );
  }
  for (const args of [["status"], ["status", "--json"], ["history"], ["history", "--json"]])
    told.push((await read(args)).output);

  // Each form was stored: the search below is of what the runs kept, not of an empty home.
  expect(machine.rows("select task from history")).toHaveLength(FORMS.length);
  const files = readdirSync(machine.home, { recursive: true, withFileTypes: true }).filter(
    (entry) => entry.isFile(),
  );
  expect(files.map((file) => file.name)).toContain("queue.db");
  const holding = files
    .map((file) => join(file.parentPath, file.name))
    .filter((path) => readFileSync(path).includes(MARKER));
  expect(holding).toEqual([]);
  expect(told.filter((text) => text.includes(MARKER))).toEqual([]);
});
