import { expect, test } from "bun:test";
import { taskOf } from "../../src/domain/task.ts";

test("a task is one command, word by word, in one folder of one repository", () => {
  const here = { repository: "/r/.git", folder: "app/" };
  const tasks = [
    taskOf(["tsc", "a", "b"], here),
    taskOf(["tsc", "a b"], here),
    taskOf(["tsc", "a", "b"], { ...here, folder: "" }),
    taskOf(["tsc", "a", "b"], { ...here, repository: "/s/.git" }),
    taskOf(["tsc", "a", "b"], { ...here, repository: undefined }),
  ];
  expect(new Set(tasks).size).toBe(tasks.length);
  expect(taskOf(["tsc", "a", "b"], { ...here })).toBe(tasks[0] ?? "");
});
