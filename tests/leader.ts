import type { Container } from "../src/domain/container.ts";

/** The pid of the process that leads a session container, which the tests of macOS and Linux start. */
export function leaderOf(container: Container): number {
  if (container.kind !== "session") throw new Error(`a ${container.kind} has no leader`);
  return container.id;
}
