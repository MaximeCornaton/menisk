import { expect, test } from "bun:test";
import { terminalWriter } from "../../src/cli/terminal/writer.ts";

const FLUSHES = 20;
const BOUND = 1000;

test("a flush listens to nothing on the stream: twenty of them leave no warning of listeners", async () => {
  const warnings: string[] = [];
  const hear = (warning: Error) => warnings.push(warning.name);
  process.on("warning", hear);
  const writer = terminalWriter({ gone: () => {}, free: () => {} });
  try {
    for (let at = 0; at < FLUSHES; at++) await writer.flush("", BOUND);
    // A warning is emitted on the next turn of the loop.
    await Bun.sleep(10);
  } finally {
    process.off("warning", hear);
    writer.close();
  }
  expect(warnings).toEqual([]);
});
