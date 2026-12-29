import { expect, test } from "bun:test";
import { join } from "node:path";
import { isObject, parseJson } from "../../src/domain/json.ts";
import { AT_MOST } from "../line-cost.ts";

const SCRIPT = join(import.meta.dir, "..", "line-cost.ts");
test("every reader of a line, the general rules included, reads it in a time that grows with its length", async () => {
  const run = Bun.spawn([process.execPath, SCRIPT], {
    env: { ...process.env, BUN_JSC_useRegExpJIT: "0" },
    stdout: "pipe",
    stderr: "inherit",
  });
  const worst = parseJson(await new Response(run.stdout).text());
  expect(await run.exited).toBe(0);
  if (!isObject(worst) || typeof worst.ratio !== "number") throw new Error("no ratio was told");
  // The reader and the piece stand in the message of a failure.
  expect({ ...worst, within: worst.ratio < AT_MOST }).toMatchObject({ within: true });
});
