import { describe, expect, test } from "bun:test";
import { b } from "../../src/cli/terminal/blocks.ts";
import { waitLine } from "../../src/cli/wait-line.ts";
import { bannerOf, standingWords } from "../../src/cli/wait-reason-text.ts";
import type { WaitReason } from "../../src/domain/queue.ts";
import { atTerminal, piped } from "../terminal.ts";
import { everyReason } from "./reasons.ts";

const text = (parts: ReturnType<typeof standingWords>) => piped([b.note(parts)]);
const head = (reason: WaitReason) => text(standingWords({ kind: "head", reason }));
const behind = (ahead: WaitReason) => text(standingWords({ kind: "behind", ahead }));

describe("the words of a refusal", () => {
  test("the banner of a pressure is the clause of its reason as a sentence, the words `menisk status` always had", () => {
    const sentence = (reason: WaitReason) => {
      const clause = head(reason);
      return `${clause.charAt(0).toUpperCase()}${clause.slice(1)}.`;
    };
    expect(text(bannerOf("warning") ?? [])).toBe(sentence({ why: "short of memory" }));
    expect(text(bannerOf("critical") ?? [])).toBe(sentence({ why: "out of memory" }));
    expect(text(bannerOf("warning") ?? [])).toBe(
      "The machine is short of memory: large jobs run one at a time.",
    );
    expect(text(bannerOf("critical") ?? [])).toBe(
      "The machine is out of memory: a job starts only when none runs.",
    );
    expect(bannerOf("normal")).toBeUndefined();
  });

  test("the line of an agent and the screen use the same clause as the banner", () => {
    const reasons: WaitReason[] = [{ why: "short of memory" }, { why: "out of memory" }];
    for (const reason of reasons) {
      const clause = head(reason);
      const standing = { kind: "head", reason } as const;
      expect(waitLine({ place: 1, of: 1, lane: "large", cost: 1, standing })).toContain(clause);
    }
    expect(
      atTerminal([b.note(standingWords({ kind: "head", reason: { why: "at once", jobs: 2 } }))], {
        columns: 80,
        plain: true,
      }),
    ).toContain("2 jobs already run at once in this lane");
  });

  test("a job behind the first of its lane is told of that job, for every reason, and never that it needs more", () => {
    for (const reason of everyReason()) {
      const line = behind(reason);
      expect(line).toStartWith("behind the first of its lane: ");
      expect(line).not.toContain("this job needs");
      expect(line).not.toBe(head(reason));
    }
  });

  test("the first of its lane is told it needs more than the lane holds, the job behind it is told that job does", () => {
    const big: WaitReason = { why: "alone", big: "itself" };
    expect(head(big)).toBe(
      "this job needs more than its lane holds: it waits for the lane to be empty",
    );
    expect(behind(big)).toBe(
      "behind the first of its lane: that job needs more than the lane holds and waits for it to be empty",
    );
  });
});
