import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import { judgedCommand, namedCommand } from "../../src/app/known-command.ts";
import { lineOf } from "../../src/app/line-of.ts";
import { FAKE_DIGEST, inAct, simulatedProcess } from "../support.ts";
import { until } from "../until.ts";
import { MAIN, TestMachine } from "./machine.ts";

/** GB of the rule that speaks of the wrapper: a large job. */
const OF_WRAPPER = 4;
/** GB of the job that holds the large lane: more than any machine has, so that what comes after it waits. */
const WHOLE_LANE = 1000;
const RULES = [
  { class: "forced", why: "w", match: "^nice bun check\\.js", cost: OF_WRAPPER, timeout: 5 },
  { class: "holds", why: "w", match: "^sleep", cost: WHOLE_LANE, timeout: 5 },
].map((rule) => ({ ...rule, cached: false }));
const PLAIN = ["bun", "check.js", "wait"];
/** The passes that make the runs of a command trusted. */
const PASSES = 3;

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine(RULES);
});
afterEach(() => machine.stop());

/** What past runs of the plain command showed, in the queue of the machine. */
async function taughtBehind(peak: number): Promise<void> {
  const line = lineOf(PLAIN);
  const { location } = await judgedCommand(line, machine.repository, []);
  const { task } = namedCommand(line, location, FAKE_DIGEST);
  const store = openQueue(join(machine.home, ".menisk", "queue.db"), simulatedProcess());
  inAct(store, () => {
    for (let run = 0; run < PASSES; run++) store.runs.saveRun(task, { peak, showsNeed: true });
  });
  store.close();
}

test.each([
  { runs: "light", peak: 0.1, weight: OF_WRAPPER },
  { runs: "heavy", peak: 30, weight: 30 },
])(
  "a queued job of a rule that speaks of the wrapper, behind $runs runs, weighs $weight GB for every reader",
  async ({ peak, weight }) => {
    await taughtBehind(peak);
    machine.start([MAIN, "run", "--", "sleep", "600"]);
    await until(async () => (await machine.status()).lanes.some((lane) => lane.running.length > 0));
    machine.start([MAIN, "run", "--", "nice", ...PLAIN]);
    const stored = await until(
      () => machine.rows<{ weight: number }>("select given_cost as weight from job")[1],
    );
    expect(stored.weight).toBe(weight);
    // Another process reads the queue: the job waits in the large jobs, at the weight it entered with.
    const large = (await machine.status()).lanes.find(({ lane }) => lane === "large");
    expect(large?.waiting.map(({ estimate }) => estimate)).toEqual([weight]);
  },
);
