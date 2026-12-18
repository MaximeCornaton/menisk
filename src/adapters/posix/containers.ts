import type { Containers } from "../../domain/container.ts";
import { guard } from "./guard.ts";
import { membersOf } from "./sessions.ts";
import { hasTerminal, type PosixReads, startInSession } from "./start.ts";

/** Containers on macOS and Linux: a session led by a guard. Each system reads its own processes. */
export function posixContainers(reads: PosixReads): Containers {
  return {
    hasTerminal,
    start: (command, env) => startInSession(reads, command, env),
    members: (container) => membersOf(reads, container),
    guard: (protocol, command) => guard(reads, protocol, command),
  };
}
