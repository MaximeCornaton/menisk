import { describe, expect, test } from "bun:test";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { posixEnd } from "../../src/adapters/posix/end.ts";

/** An end that reads `start` and signals into `sent`. */
function endOf(start: () => string | undefined) {
  const sent: Array<[number, string | 0]> = [];
  const signal = (pid: number, name: NodeJS.Signals | 0) => {
    sent.push([pid, name]);
    return true;
  };
  return { sent, end: posixEnd(start, signal) };
}

describe("the end of a process on macOS and Linux", () => {
  test("a start that has changed since the look sends no signal", () => {
    const { sent, end } = endOf(() => "another");
    end({ pid: 5, born: "one" }, "force");
    expect(sent).toEqual([]);
  });

  test("a process that has ended sends no signal", () => {
    const { sent, end } = endOf(() => undefined);
    end({ pid: 5, born: "one" }, "ask");
    expect(sent).toEqual([]);
  });

  test("the same start sends TERM for an ask and KILL for a force", () => {
    const { sent, end } = endOf(() => "one");
    end({ pid: 5, born: "one" }, "ask");
    end({ pid: 5, born: "one" }, "force");
    expect(sent).toEqual([
      [5, "SIGTERM"],
      [5, "SIGKILL"],
    ]);
  });

  test("a start unreadable at the look and at the end is signalled: a setuid program is not spared", () => {
    const { sent, end } = endOf(() => undefined);
    end({ pid: 5, born: undefined }, "force");
    expect(sent).toEqual([[5, "SIGKILL"]]);
  });

  test("a start that the system cannot tell reads as unreadable, never as another process", () => {
    const { sent, end } = endOf(() => {
      throw new NoAnswer("injected");
    });
    end({ pid: 5, born: undefined }, "force");
    end({ pid: 6, born: "one" }, "force");
    expect(sent).toEqual([[5, "SIGKILL"]]);
  });
});
