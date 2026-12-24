import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { totalmem } from "node:os";
import { readCapacity, readMachine } from "../../src/adapters/machine.ts";
import { processes, startTimes } from "../../src/adapters/processes.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { BYTES_PER_GB } from "../../src/domain/units.ts";

test.if(process.platform === "darwin")(
  "the capacity is the one of this Mac: its memory and its physical cores",
  () => {
    const asked = Bun.spawnSync(["/usr/sbin/sysctl", "-n", "hw.memsize", "hw.physicalcpu"]);
    const [bytes = 0, cores = 0] = asked.stdout.toString().trim().split("\n").map(Number);
    expect(readCapacity()).toEqual(capacityOf({ memory: bytes / BYTES_PER_GB, cores }));
  },
);

/** What a container allows in its own cgroup, when it is limited. */
function limit(file: string): string[] {
  try {
    return readFileSync(`/sys/fs/cgroup/${file}`, "utf8").trim().split(" ");
  } catch {
    return [];
  }
}

test.if(process.platform === "linux")(
  "the capacity follows the smaller of the hardware and the limits of a container",
  () => {
    const { large, threads } = readCapacity();
    const [memory = ""] = limit("memory.max");
    const bound = Math.min(
      totalmem(),
      /^\d+$/.test(memory) ? Number(memory) : Number.POSITIVE_INFINITY,
    );
    expect(large.memory).toBeCloseTo((bound / BYTES_PER_GB) * (5 / 8));
    const [quota = "", period = ""] = limit("cpu.max");
    if (/^\d+$/.test(quota)) {
      expect(threads).toBeLessThanOrEqual(
        Math.max(1, Math.round(Math.sqrt(Number(quota) / Number(period)))),
      );
    }
  },
);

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
