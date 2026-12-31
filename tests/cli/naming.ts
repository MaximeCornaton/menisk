import { mock } from "bun:test";
import { join } from "node:path";
import { posixContainers } from "../../src/adapters/posix/containers.ts";
import type { System } from "../../src/domain/system.ts";

/** The real system, but that names its processes by `startOf`, its containers included. */
export async function namedBy(startOf: (system: System) => System["startOf"]) {
  const file = join(import.meta.dir, "..", "..", "src", "adapters", "system.ts");
  const { system } = await import(file);
  const named = startOf(system);
  const { pids, memoryOf } = system;
  const reads = {
    pids,
    memoryOf,
    startOf: named,
    placeOf: () => undefined,
    ofThisBoot: () => true,
  };
  mock.module(file, () => ({
    system: { ...system, startOf: named, containers: posixContainers(reads) },
  }));
}
