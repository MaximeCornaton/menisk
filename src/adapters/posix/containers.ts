import type { Containers } from "../../domain/container.ts";
import { guard } from "./guard.ts";
import { endSession, membersOf } from "./sessions.ts";
import { hasTerminal, memoryOfMembers, type PosixReads, startInSession } from "./start.ts";

/** Containers on macOS and Linux: a session led by a guard. Each system reads its own processes. */
export function posixContainers(reads: PosixReads): Containers {
  return {
    enter: () => {},
    hasTerminal,
    start: (command, env) => startInSession(reads, command, env),
    members: (container) => membersOf(reads, container),
    memory: (container) => memoryOfMembers(reads, container),
    stop: (container, _wrapper, grace) => endSession(reads, container, grace),
    guard: (protocol, command) => guard(reads, protocol, command),
  };
}
