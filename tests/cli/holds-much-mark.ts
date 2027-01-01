import { mock } from "bun:test";
import { join } from "node:path";
import { BYTES_PER_GB, SECOND } from "../../src/domain/units.ts";

/**
 * Loaded before a program (`--preload`): the machine is as short of memory as `TOLD_PRESSURE` says, or does not tell,
 * and one process of no queue, of a pid no process has, holds 19.5 GB. No other holds anything. It is a `node`, or
 * with `TOLD_HOLDER=macos` a process of macOS that this user may not read and that the system's tool tells of. With
 * `TOLD_HOLDER=hung` that tool never answers.
 */
const ORPHAN = 2_000_000_001;
const BYTES = 19.5 * BYTES_PER_GB;
const OF_MACOS = process.env.TOLD_HOLDER === "macos";
const HELD = OF_MACOS ? { kind: "untold" } : { kind: "told", bytes: BYTES };
const PATH = OF_MACOS ? "/usr/libexec/fseventsd" : "/opt/homebrew/bin/node";
const file = join(import.meta.dir, "..", "..", "src", "adapters", "system.ts");
const { system } = await import(file);
const { NoAnswer } = await import(join(file, "..", "no-answer.ts"));
const { topMemory } = await import(join(file, "..", "macos", "top.ts"));
/** A tool that stays far longer than a test does. */
const hung = (unwanted?: AbortSignal) =>
  topMemory({ unwanted, command: ["sleep", "60"], limit: 60 * SECOND });
mock.module(file, () => ({
  system: {
    ...system,
    pressure: () => {
      const told = process.env.TOLD_PRESSURE;
      if (told === "unknown") throw new NoAnswer("the memory pressure is not told");
      return told;
    },
    pids: () => [...system.pids(), ORPHAN],
    parentOf: (pid: number) => (pid === ORPHAN ? 1 : system.parentOf(pid)),
    ownMemoryOf: (pid: number) => (pid === ORPHAN ? HELD : { kind: "ended" }),
    memoryOf: (pid: number) => (pid === ORPHAN ? HELD : system.memoryOf(pid)),
    // The tool of the system would tell of the processes of the machine the tests run on.
    othersMemory: async (unwanted?: AbortSignal) => {
      if (process.env.TOLD_HOLDER === "hung") return hung(unwanted);
      return new Map(OF_MACOS ? [[ORPHAN, BYTES]] : []);
    },
    pathOf: (pid: number) => (pid === ORPHAN ? PATH : system.pathOf(pid)),
  },
}));
