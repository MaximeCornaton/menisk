import { describe, expect, test } from "bun:test";
import { shapeOf } from "../../src/domain/task.ts";
import { taskFor } from "../support.ts";

test("a task is one command, word by word, in one folder of one repository", () => {
  const here = { repository: "/r/.git", folder: "app/" };
  const tasks = [
    taskFor(["tsc", "a", "b"], here),
    taskFor(["tsc", "a b"], here),
    taskFor(["tsc", "a", "b"], { ...here, folder: "" }),
    taskFor(["tsc", "a", "b"], { ...here, repository: "/s/.git" }),
    taskFor(["tsc", "a", "b"], { ...here, repository: undefined }),
  ];
  expect(new Set(tasks).size).toBe(tasks.length);
  expect(taskFor(["tsc", "a", "b"], { ...here })).toBe(tasks[0] ?? "");
});

describe("the shape of a task", () => {
  const here = { repository: "/r/.git", folder: "app/" };
  const shape = (...command: string[]) => shapeOf(taskFor(command, here));

  test("the same program on other files is one shape", () => {
    expect(shape("scripts/run.sh", "tests/a.test.ts")).toBe(
      shape("scripts/run.sh", "tests/b.test.ts"),
    );
    expect(shape("eslint", "a.ts", "src/b")).toBe(shape("eslint", "c.ts", "d/e"));
  });

  test("each path is a placeholder of its own: one file is not two", () => {
    expect(shape("eslint", "a.ts")).not.toBe(shape("eslint", "a.ts", "b.ts"));
  });

  test("the program is kept, even when it is a path", () => {
    expect(shape("./a.sh", "x.ts")).not.toBe(shape("./b.sh", "x.ts"));
    expect(shape("tsc", "x.ts")).not.toBe(shape("eslint", "x.ts"));
  });

  test("options, plain words and quoted text are kept", () => {
    expect(shape("tsc", "--noEmit", "x.ts")).not.toBe(shape("tsc", "--strict", "x.ts"));
    expect(shape("bun", "run", "typecheck:fast")).toBe(
      taskFor(["bun", "run", "typecheck:fast"], here),
    );
    expect(shape("sh", "-c", "cat a.ts | wc b.ts")).not.toBe(
      shape("sh", "-c", "cat c.ts | wc d.ts"),
    );
    expect(shape("tsc", "--project=a/t.json")).not.toBe(shape("tsc", "--project=b/t.json"));
    expect(shape("git", "log", "a.ts")).not.toBe(shape("git", "show", "a.ts"));
  });

  test("where it runs is kept", () => {
    const elsewhere = taskFor(["tsc", "x.ts"], { ...here, folder: "lib/" });
    expect(shapeOf(elsewhere)).not.toBe(shape("tsc", "x.ts"));
    const other = taskFor(["tsc", "x.ts"], { ...here, repository: undefined });
    expect(shapeOf(other)).not.toBe(shape("tsc", "x.ts"));
  });

  test("a placeholder is no word: a command that names a star is not a command that names a path", () => {
    expect(shape("ls", "*")).not.toBe(shape("ls", "a/b"));
  });

  test("a text that is not a task is its own shape", () => {
    expect(shapeOf("a task")).toBe("a task");
  });
});
