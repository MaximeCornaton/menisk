import { expect, test } from "bun:test";
import { queueJudge } from "../../src/app/line-judge.ts";
import { lineOf } from "../../src/app/line-of.ts";
import { NO_PAST } from "../../src/domain/estimate.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { FAKE_DIGEST } from "../support.ts";

const judge = queueJudge([], {
  pastOf: () => NO_PAST,
  limits: capacityOf({ memory: 16, cores: 10 }, "balanced"),
  digest: FAKE_DIGEST,
});

test("whoever asks again of a command is given the same answer, not another one found alike", async () => {
  const subject = { line: lineOf(["npx", "tsc"]), folder: "/" };
  expect(await judge.judged(subject)).toBe(await judge.judged(subject));
  expect(await judge.viewed(subject)).toBe(await judge.viewed(subject));
});
