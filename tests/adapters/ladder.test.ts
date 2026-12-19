import { expect, test } from "bun:test";
import { endOf, type Held } from "../../src/adapters/ladder.ts";

/** A job of `count` processes that ends by what is given to it: what it was given is kept in order. */
function job(count: number, endsOn?: string) {
  const calls: string[] = [];
  let left = count;
  const held: Held = {
    left: () => {
      calls.push("look");
      return left;
    },
    reach: (signal) => {
      calls.push(signal);
      if (endsOn === signal) left = 0;
    },
    signal: (name) => {
      calls.push(name);
      if (endsOn === name) left = 0;
    },
  };
  const steps = () => calls.filter((call) => call !== "look");
  return { held, calls, steps, end: () => (left = 0) };
}
const WAITS = { answer: 300, grace: 300 };

test("a job is noted before the first signal", async () => {
  const one = job(2, "SIGTERM");
  await endOf(one.held, WAITS, "SIGINT");
  expect(one.calls[0]).toBe("look");
});

test("INT and HUP are given to the command, then TERM, then KILL for what is left", async () => {
  for (const signal of ["SIGINT", "SIGHUP"] as const) {
    const one = job(1);
    await endOf(one.held, WAITS, signal);
    expect(one.steps()).toEqual([signal, "SIGTERM", "SIGKILL"]);
  }
});

test("a TERM asked for is the TERM of the ladder: given once, with no moment to answer", async () => {
  const one = job(1);
  // An answer that nothing could wait for: the ladder does not.
  await endOf(one.held, { answer: 600_000, grace: 50 }, "SIGTERM");
  expect(one.steps()).toEqual(["SIGTERM", "SIGKILL"]);
});

test("no signal asked for (the time limit) is the ladder alone", async () => {
  const one = job(1);
  await endOf(one.held, { answer: 600_000, grace: 50 });
  expect(one.steps()).toEqual(["SIGTERM", "SIGKILL"]);
});

test("the moment to answer ends when nothing is left, and TERM then reaches nothing more", async () => {
  const one = job(1, "SIGINT");
  await endOf(one.held, { answer: 600_000, grace: 50 }, "SIGINT");
  expect(one.steps()).toEqual(["SIGINT", "SIGTERM", "SIGKILL"]);
});

test("the moment to answer ends when the command has ended, and what it left gets TERM at once", async () => {
  const one = job(2, "SIGTERM");
  const exited = Promise.withResolvers<number>();
  const stopping = endOf(one.held, { answer: 600_000, grace: 600_000 }, "SIGINT", exited.promise);
  exited.resolve(130);
  await stopping;
  expect(one.steps()).toEqual(["SIGINT", "SIGTERM", "SIGKILL"]);
});

test("what the job holds is looked at again during the moment to answer", async () => {
  const one = job(1);
  const stopping = endOf(one.held, { answer: 600_000, grace: 50 }, "SIGINT");
  const before = () => one.calls.filter((call) => call === "look").length;
  const first = before();
  for (const deadline = Date.now() + 20_000; before() < first + 3; await Bun.sleep(20)) {
    if (Date.now() > deadline) throw new Error("it was not looked at again");
  }
  one.end();
  await stopping;
});

test("the grace ends as soon as nothing is left", async () => {
  const one = job(1, "SIGTERM");
  await endOf(one.held, { answer: 0, grace: 600_000 }, "SIGTERM");
  expect(one.steps()).toEqual(["SIGTERM", "SIGKILL"]);
});
