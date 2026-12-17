import { expect, test } from "bun:test";
import { readMachine } from "../../src/adapters/machine.ts";
import { processes, startTimes } from "../../src/adapters/processes.ts";

test("the machine answers every time it is asked", () => {
  for (let poll = 0; poll < 200; poll++) {
    const { capacity, pressure } = readMachine();
    expect(capacity.large.memory).toBeGreaterThan(1);
    expect(capacity.threads).toBeGreaterThanOrEqual(1);
    expect(["normal", "warning", "critical"]).toContain(pressure);
    expect(processes()).toContainEqual({ pid: process.pid, parent: process.ppid });
    expect(startTimes([process.pid]).size).toBe(1);
  }
});
