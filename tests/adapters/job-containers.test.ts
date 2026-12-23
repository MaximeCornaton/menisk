import { describe, expect, test } from "bun:test";
import { JobContainers } from "../../src/adapters/containers.ts";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { type Containers, NoContainer } from "../../src/domain/container.ts";

/** Containers of a program that has a terminal or has none: nothing else is asked of them here. */
const withTerminal = (terminal: boolean): Containers => ({
  hasTerminal: () => terminal,
  start: () => Promise.reject(new NoContainer("a fake")),
  members: () => [],
  memory: () => 0,
  stop: () => {},
  guard: () => Promise.resolve("notAsked"),
});

describe("the containers of a job", () => {
  test("a system with none holds no new job, and answers NoAnswer to what only containers have", () => {
    const none = new JobContainers(undefined);
    expect(none.available).toBe(false);
    expect(none.forNewJob()).toBeUndefined();
    expect(() => none.ofThisSystem()).toThrow(NoAnswer);
  });

  test("a program with a terminal keeps its own way: no new job is held", () => {
    const own = withTerminal(true);
    const containers = new JobContainers(own);
    expect(containers.available).toBe(true);
    expect(containers.forNewJob()).toBeUndefined();
    expect(containers.ofThisSystem()).toBe(own);
  });

  test("a program with no terminal holds a new job in the containers of its system", () => {
    const own = withTerminal(false);
    expect(new JobContainers(own).forNewJob()).toBe(own);
  });
});
