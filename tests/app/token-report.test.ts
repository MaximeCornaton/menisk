import { expect, test } from "bun:test";
import type { Conversation } from "../../src/adapters/claude-transcripts.ts";
import { UsageStore } from "../../src/adapters/usage-store.ts";
import { tokenReport } from "../../src/app/token-report.ts";
import { DAY, MINUTE } from "../../src/domain/units.ts";
import { call } from "../domain/calls.ts";
import { inUsageAct, simulatedProcess, testActs } from "../support.ts";

test("only who can choose a cache is advised one: main conversations, and types that can be defined", () => {
  const store = new UsageStore(":memory:", simulatedProcess());
  const known: Pick<Conversation, "kind" | "agentType">[] = [
    { kind: "session", agentType: "" },
    { kind: "subagent", agentType: "builder" },
    { kind: "subagent", agentType: "fork" },
    { kind: "subagent", agentType: "" },
  ];
  inUsageAct(store, () => {
    for (const [at, of] of known.entries())
      store.saveConversation({ ...of, id: `c${at}`, session: `c${at}`, title: "" });
    for (const conversation of [...known.map((_, at) => `c${at}`), "not known"])
      for (const minute of [0, 6])
        store.saveCall(
          call({
            id: `${conversation}, ${minute}`,
            conversation,
            at: minute * MINUTE,
            tokens: { cacheWrite5m: 1_000_000 },
          }),
        );
  });
  const report = tokenReport(store, testActs(), { since: 0, until: 7 * DAY }, "model");
  store.close();
  const alone = { paid: expect.closeTo(10), saving: expect.closeTo(1.8), estimated: false };
  expect(report.oneHourCache).toHaveLength(2);
  expect(report.oneHourCache).toContainEqual({ ...alone, type: "builder", kind: "subagent" });
  expect(report.oneHourCache).toContainEqual({ ...alone, type: "main session", kind: "session" });
  expect(report.total?.calls).toBe(2 * (known.length + 1));
});
