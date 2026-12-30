import { spyOn } from "bun:test";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { system } from "../../src/adapters/system.ts";

/** Loaded before a program (`--preload`): the system does not answer when it is asked when a process started. */
spyOn(system, "startOf").mockImplementation(() => {
  throw new NoAnswer("the processes cannot be read");
});
