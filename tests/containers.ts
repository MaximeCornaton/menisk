import type { Containers } from "../src/domain/container.ts";
import type { System } from "../src/domain/system.ts";

const none = (): never => {
  throw new Error("this system has no containers");
};

/**
 * The containers of a system, for the suites that test them. Where there are none (Windows) those suites are
 * skipped, and anything that still reaches one fails loudly instead of being read as an answer.
 */
export const containersOf = ({ containers }: System): Containers =>
  containers ?? {
    enter: none,
    hasTerminal: none,
    start: none,
    members: none,
    memory: none,
    stop: none,
  };
