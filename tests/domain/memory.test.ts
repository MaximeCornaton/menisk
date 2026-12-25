import { expect, test } from "bun:test";
import { size } from "../../src/cli/terminal/values.ts";
import { memoryOfProcesses, type ProcessMemory, tells, together } from "../../src/domain/memory.ts";
import { BYTES_PER_GB } from "../../src/domain/units.ts";

const told = (gb: number): ProcessMemory => ({ kind: "told", bytes: gb * BYTES_PER_GB });
const of = (memories: ProcessMemory[]) =>
  memoryOfProcesses([...memories.keys()], (pid) => memories[pid] ?? { kind: "ended" });

test("a process that ended needs nothing, and takes nothing from the sum being whole", () => {
  expect(of([told(1), { kind: "ended" }, told(2)])).toEqual({ gb: 3, complete: true });
});

test("a process the system does not tell of leaves what is seen, as a minimum", () => {
  expect(of([told(1), { kind: "untold" }, told(2)])).toEqual({ gb: 3, complete: false });
  expect(of([{ kind: "untold" }])).toEqual({ gb: 0, complete: false });
});

test("sums are whole only when each of them is", () => {
  const whole = { gb: 1, complete: true };
  expect(together([whole, whole])).toEqual({ gb: 2, complete: true });
  expect(together([whole, { gb: 1, complete: false }])).toEqual({ gb: 2, complete: false });
  expect(together([])).toEqual({ gb: 0, complete: true });
});

test("a minimum tells nothing exactly when it would read 0", () => {
  for (const gb of [0, 0.02, 0.049, 0.05, 0.06, 1]) {
    expect(tells({ gb, complete: false })).toBe(size(gb, "pipe") !== "0.0GB");
    expect(tells({ gb, complete: true })).toBe(true);
  }
});
