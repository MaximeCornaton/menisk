import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UsageStore } from "../../src/adapters/usage-store.ts";
import { indexTranscripts } from "../../src/app/index-transcripts.ts";
import { tokenReport } from "../../src/app/token-report.ts";
import { DAY } from "../../src/domain/units.ts";
import { inUsageAct, simulatedProcess, testActs } from "../support.ts";

let root: string;
let store: UsageStore;
const acts = testActs();
let session: string;
let subagent: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-"));
  store = new UsageStore(":memory:", simulatedProcess());
  mkdirSync(join(root, "project", "s1", "subagents"), { recursive: true });
  session = join(root, "project", "s1.jsonl");
  subagent = join(root, "project", "s1", "subagents", "agent-a1.jsonl");
});
afterEach(() => {
  store.close();
  rmSync(root, { recursive: true });
});

const answer = (id: string, output = 10, model = "claude-opus-5-5") =>
  `${JSON.stringify({
    type: "assistant",
    timestamp: "2026-12-17T08:00:00.000Z",
    message: {
      id,
      model,
      usage: {
        input_tokens: 1,
        cache_read_input_tokens: 2,
        cache_creation_input_tokens: 7,
        cache_creation: { ephemeral_5m_input_tokens: 3, ephemeral_1h_input_tokens: 4 },
        output_tokens: output,
        speed: "standard",
      },
    },
  })}\n`;

const callsSince = () => inUsageAct(store, () => store.callsSince(0));
const ids = () =>
  callsSince()
    .map((call) => call.id)
    .sort();

describe("indexTranscripts", () => {
  test("reads the tokens of a call, once for an answer written on several lines", () => {
    writeFileSync(session, answer("m1") + answer("m1"));
    indexTranscripts(root, store, acts);
    expect(callsSince()).toEqual([
      {
        id: "m1",
        conversation: "s1",
        model: "claude-opus-5-5",
        fast: false,
        at: Date.parse("2026-12-17T08:00:00.000Z"),
        tokens: { input: 1, cacheRead: 2, cacheWrite5m: 3, cacheWrite1h: 4, output: 10 },
      },
    ]);
  });

  test("reads only what was added, and waits for the end of a line being written", () => {
    const half = answer("m2").slice(0, 80);
    writeFileSync(session, answer("m1") + half);
    indexTranscripts(root, store, acts);
    expect(ids()).toEqual(["m1"]);
    appendFileSync(session, answer("m2").slice(80));
    indexTranscripts(root, store, acts);
    expect(ids()).toEqual(["m1", "m2"]);
  });

  test("reads a rewritten transcript from its start", () => {
    writeFileSync(session, answer("m1") + answer("m2"));
    indexTranscripts(root, store, acts);
    writeFileSync(session, answer("m3"));
    indexTranscripts(root, store, acts);
    expect(ids()).toEqual(["m1", "m2", "m3"]);
  });

  test("ignores broken lines, other records and messages no model wrote", () => {
    writeFileSync(
      session,
      `{"usage" broken\n{"type":"user","usage":{}}\n${answer("m0", 1, "<synthetic>")}${answer("m1")}`,
    );
    indexTranscripts(root, store, acts);
    expect(ids()).toEqual(["m1"]);
  });

  test("names a subagent by its task, under its session", () => {
    writeFileSync(session, `{"type":"ai-title","aiTitle":"Night work"}\n${answer("m1")}`);
    writeFileSync(subagent, answer("m2", 5000));
    writeFileSync(
      subagent.replace(".jsonl", ".meta.json"),
      JSON.stringify({ agentType: "red-team", description: "Break the plan" }),
    );
    indexTranscripts(root, store, acts);
    const labels = (split: "session" | "agent" | "type") =>
      tokenReport(store, acts, { since: 0, until: DAY }, split).groups.map((group) => group.label);
    expect(labels("session")).toEqual(["Night work"]);
    expect(labels("agent")).toEqual(["Break the plan", "Night work"]);
    expect(labels("type")).toEqual(["red-team", "main session"]);
  });
});
