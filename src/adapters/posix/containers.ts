import type { Containers } from "../../domain/container.ts";
import type { System } from "../../domain/system.ts";
import { guard } from "./guard.ts";
import { endGroups, membersOf } from "./sessions.ts";
import { hasTerminal, memoryOfMembers, type PosixReads, startInSession } from "./start.ts";

/** A system that has containers: macOS and Linux. */
export type PosixSystem = System & { containers: Containers };

/** Containers on macOS and Linux: a session led by a guard. Each system reads its own processes. */
export function posixContainers(reads: PosixReads): Containers {
  return {
    hasTerminal,
    start: (command, env) => startInSession(reads, command, env),
    members: (container) => membersOf(reads, container),
    memory: (container) => memoryOfMembers(reads, container),
    stop: (container, _wrapper, force) => endGroups(reads, container, force),
    guard: (protocol, command) => guard(reads, protocol, command),
  };
}
