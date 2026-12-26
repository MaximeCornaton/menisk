import { expect, test } from "bun:test";
import { join } from "node:path";
import { PIPE_HOLDS } from "../cli/machine.ts";

const SOURCE = join(import.meta.dir, "..", "..", "src");
/** Reads nothing for a while, then all of it. */
const SLOW = "{ sleep 0.5; cat; }";

/** What a slow reader gets of the errors of a program of these lines, its pipe one that never waits, or that does. */
async function readSlowly(program: string, { waits }: { waits: boolean }): Promise<string> {
  // To read the stream of the process is what makes its pipe one that never waits.
  const source = `${waits ? "" : "void process.stderr;"}\n${program}`;
  const child = Bun.spawn(
    ["/bin/sh", "-c", `"$@" 2>&1 >/dev/null | ${SLOW}`, "sh", process.execPath, "-e", source],
    { stdout: "pipe" },
  );
  return await new Response(child.stdout).text();
}

const LONG = 3 * PIPE_HOLDS;

test.each([{ waits: true }, { waits: false }])(
  "all of a text is written, whatever its bytes: %p",
  async (pipe) => {
    const program = `
      const { writeWhole } = await import("${SOURCE}/adapters/whole-write.ts");
      await writeWhole("errors", "é".repeat(${LONG}));
      process.exit(0);`;
    expect(await readSlowly(program, pipe)).toBe("é".repeat(LONG));
  },
);

test.each([{ waits: true }, { waits: false }])(
  "messages keep their order, and the program does not end before they are taken: %p",
  async (pipe) => {
    const program = `
      const { say, sayBug } = await import("${SOURCE}/cli/messages.ts");
      say("a".repeat(${LONG}));
      say("second");
      sayBug("third");`;
    expect(await readSlowly(program, pipe)).toBe(
      `menisk: ${"a".repeat(LONG)}\nmenisk: second\n${Bun.inspect("third")}\n`,
    );
  },
);
