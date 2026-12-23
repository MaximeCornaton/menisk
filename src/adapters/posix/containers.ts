import type { Containers } from "../../domain/container.ts";
import { guard } from "./guard.ts";
import { endGroups, membersOf } from "./sessions.ts";
import { hasTerminal, memoryOfMembers, type PosixReads, startInSession } from "./start.ts";

/** Containers on macOS and Linux: a session led by a guard. Each system reads its own processes. */
export function posixContainers(reads: PosixReads): Containers {
  return {
    enter: () => {},
    hasTerminal,
    start: (command, env) => startInSession(reads, command, env),
    members: (container) => membersOf(reads, container),
    memory: (container) => memoryOfMembers(reads, container),
    stop: (container, _wrapper, force) => endGroups(reads, container, force),
    guard: (protocol, command) => guard(reads, protocol, command),
  };
}
