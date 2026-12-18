import { expect, test } from "bun:test";
import { Busy, NoAnswer, Unsupported } from "../../src/adapters/no-answer.ts";
import { whileBusy } from "../../src/app/while-busy.ts";

test("a write that finds the database busy is done again until it works", async () => {
  let tries = 0;
  const done = await whileBusy(() => {
    if (++tries < 4) throw new Busy("busy");
    return "done";
  }, 5_000);
  expect({ done, tries }).toEqual({ done: "done", tries: 4 });
});

test("a database that stays busy gives up after the wait, with the error", async () => {
  const before = Date.now();
  await expect(
    whileBusy(() => {
      throw new Busy("busy");
    }, 300),
  ).rejects.toBeInstanceOf(Busy);
  expect(Date.now() - before).toBeGreaterThanOrEqual(300);
});

test("any other error is not waited for", async () => {
  for (const error of [new Unsupported("no"), new NoAnswer("no"), new Error("no")]) {
    let tries = 0;
    await expect(
      whileBusy(() => {
        tries++;
        throw error;
      }, 5_000),
    ).rejects.toBe(error);
    expect(tries).toBe(1);
  }
});
