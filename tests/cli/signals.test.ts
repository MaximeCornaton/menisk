import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { constants } from "node:os";
import { TestMachine } from "./machine.ts";

// What a caller sees of a command is the same in a container as without one: by status, and by signal.
setDefaultTimeout(60_000);

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine([]);
});
afterEach(() => machine.stop());

const SIGNALS = [
  "SEGV",
  "ABRT",
  "PIPE",
  "BUS",
  "XFSZ",
  "QUIT",
  "HUP",
  "USR1",
  "INT",
  "TERM",
  "KILL",
];

/** What a shell reports of a command it ran: 128 and the number of the signal that ended it. */
async function direct(script: string): Promise<number> {
  const child = Bun.spawn(["/bin/sh", "-c", `/bin/sh -c '${script}'; echo $?`], {
    detached: true,
    stdout: "pipe",
    stderr: "ignore",
  });
  return Number((await new Response(child.stdout).text()).trim());
}

for (const name of SIGNALS) {
  test(`the command that ends by SIG${name} ends the same with and without a container`, async () => {
    const script = `kill -s ${name} $$`;
    const { code } = await machine.result(machine.menisk("run", "--", "/bin/sh", "-c", script));
    expect(code).toBe(await direct(script));
    expect(code).toBe(
      128 + (constants.signals[`SIG${name}` as keyof typeof constants.signals] ?? 0),
    );
  });
}

for (const status of [0, 1, 7]) {
  test(`the command that exits with ${status} gives ${status}`, async () => {
    const { code } = await machine.result(
      machine.menisk("run", "--", "/bin/sh", "-c", `exit ${status}`),
    );
    expect(code).toBe(status);
  });
}
