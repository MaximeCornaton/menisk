import { expect, test } from "bun:test";
import { join } from "node:path";
import { isObject, parseJson } from "../../src/domain/json.ts";
import { AT_MOST, PARTS } from "../line-cost.ts";

const SCRIPT = join(import.meta.dir, "..", "line-cost.ts");

async function worstOf(part: number) {
  const run = Bun.spawn([process.execPath, SCRIPT, String(part)], {
    env: { ...process.env, BUN_JSC_useRegExpJIT: "0" },
    stdout: "pipe",
    stderr: "inherit",
  });
  const worst = parseJson(await new Response(run.stdout).text());
  expect(await run.exited).toBe(0);
  if (!isObject(worst) || typeof worst.ratio !== "number") throw new Error("no ratio was told");
  return { ...worst, within: worst.ratio < AT_MOST };
}

test("the general rules and the reading of the hook take a time that grows with the length of the line", async () => {
  const parts = await Promise.all(Array.from({ length: PARTS }, (_, part) => worstOf(part)));
  // The reader and the piece stand in the message of a failure.
  for (const worst of parts) expect(worst).toMatchObject({ within: true });
});
