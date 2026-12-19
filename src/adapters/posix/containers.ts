import type { Container, Containers, SessionContainer } from "../../domain/container.ts";
import { NoAnswer } from "../no-answer.ts";
import { guard } from "./guard.ts";
import { endGroups, membersOf } from "./sessions.ts";
import { hasTerminal, memoryOfMembers, type PosixReads, startInSession } from "./start.ts";

/** A job is the kind of another system: its processes cannot be read from here, which is not "none". */
function sessionOf(container: Container): SessionContainer {
  if (container.kind !== "session") throw new NoAnswer("this system has no job of that kind");
  return container;
}

/** Containers on macOS and Linux: a session led by a guard. Each system reads its own processes. */
export function posixContainers(reads: PosixReads): Containers {
  return {
    enter: () => {},
    leave: () => {},
    hasTerminal,
    // An agent stops a wrapper by a signal to it: nothing else tells that its owner is gone.
    abandoned: () => new Promise<void>(() => {}),
    start: (command, env) => startInSession(reads, command, env),
    members: (container) => membersOf(reads, sessionOf(container)),
    memory: (container) => memoryOfMembers(reads, sessionOf(container)),
    stop: (container, _wrapper, force) => endGroups(reads, sessionOf(container), force),
    guard: (protocol, command) => guard(reads, protocol, command),
  };
}
