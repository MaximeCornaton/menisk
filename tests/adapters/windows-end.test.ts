import { describe, expect, test } from "bun:test";
import { type ProcessHandles, windowsEnd } from "../../src/adapters/windows/end.ts";

const HANDLE = 7n;

/** Handles that say what the process was created at, and note what was done with them. */
function handlesOf(created: string | undefined, opens = true) {
  const done: string[] = [];
  const handles: ProcessHandles = {
    open: () => {
      done.push("open");
      return opens ? HANDLE : undefined;
    },
    createdAt: () => created,
    terminate: () => void done.push("terminate"),
    close: () => void done.push("close"),
  };
  return { done, handles };
}

describe("the end of a process on Windows", () => {
  test("a process created at another time than the one found is not ended, and the handle is closed", () => {
    const { done, handles } = handlesOf("2");
    windowsEnd(handles)({ pid: 5, born: "1" }, "force");
    expect(done).toEqual(["open", "close"]);
  });

  test("the process that was found is ended once, and the handle is closed", () => {
    const { done, handles } = handlesOf("1");
    windowsEnd(handles)({ pid: 5, born: "1" }, "force");
    expect(done).toEqual(["open", "terminate", "close"]);
  });

  test("an ask ends as a force does: Windows has no TERM", () => {
    const { done, handles } = handlesOf("1");
    windowsEnd(handles)({ pid: 5, born: "1" }, "ask");
    expect(done).toEqual(["open", "terminate", "close"]);
  });

  test("a process that cannot be opened is left alone", () => {
    const { done, handles } = handlesOf("1", false);
    windowsEnd(handles)({ pid: 5, born: "1" }, "force");
    expect(done).toEqual(["open"]);
  });

  test("a start that was not told ends nothing, whatever the handle says", () => {
    const { done, handles } = handlesOf(undefined);
    windowsEnd(handles)({ pid: 5, born: undefined }, "force");
    expect(done).toEqual([]);
  });

  test("a creation time that Windows does not tell ends nothing, and the handle is closed", () => {
    const { done, handles } = handlesOf(undefined);
    windowsEnd(handles)({ pid: 5, born: "1" }, "force");
    expect(done).toEqual(["open", "close"]);
  });

  test("the handle is closed when the end throws", () => {
    const { done, handles } = handlesOf("1");
    const failing: ProcessHandles = {
      ...handles,
      terminate: () => {
        throw new Error("refused");
      },
    };
    expect(() => windowsEnd(failing)({ pid: 5, born: "1" }, "force")).toThrow("refused");
    expect(done).toEqual(["open", "close"]);
  });
});
