import { describe, expect, test } from "bun:test";
import { b } from "../../src/cli/terminal/blocks.ts";
import { waitLine } from "../../src/cli/wait-line.ts";
import { bannerOf, clauseOf, sentenceOf } from "../../src/cli/wait-reason-text.ts";
import type { WaitReason } from "../../src/domain/queue.ts";
import { atTerminal, piped } from "../terminal.ts";

const text = (parts: ReturnType<typeof clauseOf>) => piped([b.note(parts)]);

describe("the words of a refusal", () => {
  test("the banner of a pressure is the sentence of its reason, the words `menisk status` always had", () => {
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
      const clause = text(clauseOf(reason));
      expect(text(sentenceOf(reason))).toBe(`${clause.charAt(0).toUpperCase()}${clause.slice(1)}.`);
      const place = { place: 1, of: 1, lane: "large", cost: 1, reason } as const;
      expect(waitLine(place)).toContain(clause);
    }
    expect(
      atTerminal([b.note(clauseOf({ why: "at once", jobs: 2 }))], { columns: 80, plain: true }),
    ).toContain("2 jobs already run at once in this lane");
  });
});
