import type { Containers } from "../../domain/container.ts";
import { NO_RECORD } from "../../domain/stop-record.ts";
import { signalTo, stepOnce } from "../stop.ts";
import { guard } from "./guard.ts";
import { membersOf, sessionSteps } from "./sessions.ts";
import { hasTerminal, memoryOfMembers, type PosixReads, startInSession } from "./start.ts";

/** Containers on macOS and Linux: a session led by a guard. Each system reads its own processes. */
export function posixContainers(reads: PosixReads): Containers {
  return {
    enter: () => {},
    hasTerminal,
    start: (command, env, folder) => startInSession(reads, command, env, folder),
    members: (container, _wrapper, roster) => membersOf(reads, container, roster),
    memory: (container) => memoryOfMembers(reads, container),
    step: (container, roster, order) =>
      stepOnce(sessionSteps(reads, container, signalTo, { roster, record: NO_RECORD }), order),
    guard: (protocol, command) => guard(reads, protocol, command),
  };
}
