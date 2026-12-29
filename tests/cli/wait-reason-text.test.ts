import { describe, expect, test } from "bun:test";
import { threadsDoc } from "../../src/cli/status-threads.ts";
import { b } from "../../src/cli/terminal/blocks.ts";
import { waitLine } from "../../src/cli/wait-line.ts";
import {
  passingStep,
  shortageBlocks,
  stationWords,
  waitWords,
} from "../../src/cli/wait-reason-text.ts";
import type { Pressure, WaitReason } from "../../src/domain/queue.ts";
import { at } from "../support.ts";
import { atTerminal, piped } from "../terminal.ts";
import { screen } from "./fixtures.ts";
import { everyReason } from "./reasons.ts";

const text = (parts: ReturnType<typeof stationWords>) => piped([b.note(parts)]);
const head = (reason: WaitReason) => text(stationWords({ kind: "refused", reason }));
const PLACE_OF_HEAD = 2;
const PRESSURE: WaitReason = { why: "short of memory" };
const behind = (ahead: WaitReason) =>
  text(stationWords({ kind: "behind", place: PLACE_OF_HEAD, ahead }));

describe("the words of a refusal", () => {
  test("the banner of a pressure is the clause of its reason as a sentence, the words `menisk status` always had", () => {
    const sentence = (reason: WaitReason) =>
      `${head(reason).charAt(0).toUpperCase()}${head(reason).slice(1)}.`;
    const banner = (pressure: Pressure) => piped(shortageBlocks(pressure));
    expect(banner("warning")).toBe(sentence({ why: "short of memory" }));
    expect(banner("critical")).toBe(sentence({ why: "out of memory" }));
    expect(banner("warning")).toBe("The machine is short of memory: large jobs run one at a time.");
    expect(shortageBlocks("normal")).toEqual([]);
  });

  const WITHOUT_IT =
    "more than all the queue's jobs together. Menisk does not stop it, and nobody should but whoever started it.";
  const whoHolds = (name: string | null, processes: number) =>
    piped(shortageBlocks("warning", { name, pid: 41230, processes, used: 19.5 })).split("\n")[1];

  test("under the banner of a shortage, the program outside the queue that holds more than its jobs", () => {
    expect(whoHolds("node", 3)).toBe(
      `Outside the queue, "node" holds 19.5GB in 3 processes (largest: pid 41230), ${WITHOUT_IT}`,
    );
    expect(whoHolds("node", 1)).toBe(
      `Outside the queue, "node" holds 19.5GB in 1 process (pid 41230), ${WITHOUT_IT}`,
    );
    expect(whoHolds(null, 10)).toBe(
      `Outside the queue, a program with no name to show holds 19.5GB in 10 processes (largest: pid 41230), ${WITHOUT_IT}`,
    );
    const holder = { name: "node", pid: 41230, processes: 1, used: 19.5 };
    expect(shortageBlocks("normal", holder)).toEqual([]);
  });

  test("the line of an agent says the clause of a head, the same words as the banner", () => {
    const reasons: WaitReason[] = [{ why: "short of memory" }, { why: "out of memory" }];
    for (const reason of reasons) {
      const clause = head(reason);
      const station = { kind: "refused", reason } as const;
      expect(waitLine({ place: 1, of: 1, lane: "large", cost: 1, station })).toContain(clause);
    }
    expect(
      atTerminal([b.note(stationWords({ kind: "refused", reason: { why: "at once", jobs: 2 } }))], {
        columns: 80,
        plain: true,
      }),
    ).toContain("2 jobs already run at once in this lane");
  });

  test("the live screen says of a head, on its line, the clause the banner gives as a sentence", () => {
    const mobile = at(screen.sessions, 1);
    const heads = new Map([
      [at(mobile.waiting, 0).pid, { kind: "refused" as const, reason: PRESSURE }],
    ]);
    const lines = atTerminal(threadsDoc({ view: { ...screen.view, heads }, sessions: [mobile] }), {
      columns: 120,
      plain: true,
    });
    expect(lines).toContain(`1st, ${head(PRESSURE)}`);
  });

  test("a head that may be passed is said so: the rule to the agent that waits, the time left to the screen", () => {
    const head = { kind: "refused", reason: PRESSURE, passable: 90_000 } as const;
    expect(waitLine({ place: 1, of: 2, lane: "large", cost: 1, station: head })).toEndWith(
      ", smaller jobs may pass it for up to 10m00s",
    );
    expect(passingStep(head)).toMatchObject([{ facts: ["for ", { t: "duration", ms: 90_000 }] }]);
    const closed = { kind: "refused", reason: PRESSURE } as const;
    expect(waitWords(closed)).toEqual(stationWords(closed));
    expect(passingStep(closed)).toEqual([]);
  });

  test("a job behind a head is told of that head by its place, for every reason, and never what is true of itself", () => {
    for (const reason of everyReason()) {
      const line = behind(reason);
      expect(line).toStartWith(`behind place ${PLACE_OF_HEAD}, which cannot start yet: `);
      expect(line).not.toContain("this job");
      expect(line).not.toContain("this one");
      expect(line).not.toBe(head(reason));
    }
  });

  test("the head is told it needs more than the lane holds, the job behind it is told that job does", () => {
    const big: WaitReason = { why: "alone", big: "itself" };
    expect(head(big)).toBe(
      "this job needs more than its lane holds: it waits for the lane to be empty",
    );
    expect(behind(big)).toBe(
      "behind place 2, which cannot start yet: that job needs more than the lane holds and waits for it to be empty",
    );
    expect(behind({ why: "alone", big: "another" })).toBe(
      "behind place 2, which cannot start yet: that job waits for a job larger than the lane to end",
    );
    expect(behind({ why: "memory", gb: 2 })).toBe(
      "behind place 2, which cannot start yet: this lane lacks 2.0GB for that job",
    );
  });
});
