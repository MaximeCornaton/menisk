import { describe, expect, test } from "bun:test";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { contentReader } from "../../src/app/content-reader.ts";
import { taskNamed } from "../support.ts";

const TASK = taskNamed("task");
const FILES = { key: "key", name: "name" };

describe("the reader of the files of a job", () => {
  test("reads the files of its task where its checks are", async () => {
    const asked: string[][] = [];
    const read = contentReader(TASK, "/top", async (task, top) => {
      asked.push([task, top]);
      return FILES;
    });
    expect(await read()).toEqual(FILES);
    expect(asked).toEqual([[TASK.text, "/top"]]);
  });

  test("reads nothing for a rule with no checks", async () => {
    const read = contentReader(TASK, undefined, async () => {
      throw new Error("asked");
    });
    expect(await read()).toBeUndefined();
  });

  test("an answer that cannot be had is files that cannot be told", async () => {
    const read = contentReader(TASK, "/top", async () => {
      throw new NoAnswer("git status answered nothing");
    });
    expect(await read()).toBeUndefined();
  });

  test("a bug is not read as an answer", async () => {
    const read = contentReader(TASK, "/top", async () => {
      throw new Error("bug");
    });
    await expect(read()).rejects.toThrow("bug");
  });
});
