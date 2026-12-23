import { describe, expect, test } from "bun:test";
import { lineOf } from "../../src/app/line-of.ts";
import { hideLine } from "../../src/domain/redaction.ts";
import { displayOf, shapeOf } from "../../src/domain/task.ts";
import { FAKE_DIGEST, shownAs, taskFor } from "../support.ts";

test("a task is one command, word by word, in one folder of one repository", () => {
  const here = { repository: "/r/.git", folder: "app/" };
  const tasks = [
    taskFor(["tsc", "a", "b"], here),
    taskFor(["tsc", "a b"], here),
    taskFor(["tsc", "a", "b"], { ...here, folder: "" }),
    taskFor(["tsc", "a", "b"], { ...here, repository: "/s/.git" }),
    taskFor(["tsc", "a", "b"], { ...here, repository: undefined }),
  ];
  expect(new Set(tasks.map(({ text }) => text)).size).toBe(tasks.length);
  expect(taskFor(["tsc", "a", "b"], { ...here }).text).toBe(tasks[0]?.text ?? "");
});

describe("the shape of a task", () => {
  const here = { repository: "/r/.git", folder: "app/" };
  const shape = (...command: string[]) => shapeOf(taskFor(command, here).text);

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
      taskFor(["bun", "run", "typecheck:fast"], here).text,
    );
    expect(shape("sh", "-c", "cat a.ts | wc b.ts")).not.toBe(
      shape("sh", "-c", "cat c.ts | wc d.ts"),
    );
    expect(shape("tsc", "--project=a/t.json")).not.toBe(shape("tsc", "--project=b/t.json"));
    expect(shape("git", "log", "a.ts")).not.toBe(shape("git", "show", "a.ts"));
  });

  test("where it runs is kept", () => {
    const elsewhere = taskFor(["tsc", "x.ts"], { ...here, folder: "lib/" });
    expect(shapeOf(elsewhere.text)).not.toBe(shape("tsc", "x.ts"));
    const other = taskFor(["tsc", "x.ts"], { ...here, repository: undefined });
    expect(shapeOf(other.text)).not.toBe(shape("tsc", "x.ts"));
  });

  test("a placeholder is no word: a command that names a star is not a command that names a path", () => {
    expect(shape("ls", "*")).not.toBe(shape("ls", "a/b"));
  });

  // Hidden to the end of its word, a secret takes the spaces of the word with it: what is left may look like a path.
  test("a word that holds a hidden value never stands for any path", () => {
    const script = (text: string) => shape("node", "-e", text);
    expect(script("f('https://h/a?token=x').then(g)")).not.toBe(
      script("require('/a/heavy.js')({token: 1})"),
    );
  });

  test("any variable env is given stays in its place, and so does the program after it", () => {
    expect(shape("env", "my-conn=1", "./a.sh")).not.toBe(shape("env", "my-conn=1", "./b.sh"));
  });

  test("a text that is not a task is its own shape", () => {
    expect(shapeOf("a task")).toBe("a task");
  });
});

describe("what a task and a shown line keep of a secret", () => {
  const here = { repository: "/r/.git", folder: "app/" };
  const SECRET = "fake-secret-value";
  const LINES = [
    ["env", `NPM_TOKEN=${SECRET}`, "npx", "tsc"],
    ["env", `npm_config_token=${SECRET}`, "npx", "tsc"],
    [`NPM_TOKEN=${SECRET}`, "npx", "tsc"],
    ["curl", `https://user:${SECRET}@host/x`],
    ["bash", "-c", `API_KEY=${SECRET} ./run.sh`],
    ["env", "-S", `A=${SECRET} npx jest`],
    ["env", "-S", `api_key=${SECRET} npx jest`],
    ["env", `-Sapi_key=${SECRET} npx jest`],
    ["env", `--split-string=api_key=${SECRET} npx jest`],
    ["env", "-S", `a=x b=${SECRET} npx jest`],
    ["curl", "--token", SECRET],
    ["curl", `--password=${SECRET}`],
    ["curl", "-H", `Authorization: Bearer ${SECRET}`],
    ["curl", `HTTPS://user:${SECRET}@host/x`],
    ["sh", "-c", `api_key=${SECRET} true`],
    [`MyToken=${SECRET}`, "npx", "tsc"],
  ];

  test.each(LINES)("%s: neither the task nor the shown line holds it", (...command) => {
    expect(taskFor(command, here).text).not.toContain(SECRET);
    expect(shownAs(command).text).not.toContain(SECRET);
  });

  test("a value is told from another by its digest, a variable by its name", () => {
    const one = (value: string) => taskFor(["env", `NPM_TOKEN=${value}`, "npx", "tsc"], here).text;
    expect(one("fake-a")).toBe(one("fake-b"));
    expect(one("fake-a")).not.toBe(one("fake-aa"));
    expect(taskFor(["env", "A=1", "tsc"], here).text).not.toBe(
      taskFor(["env", "B=1", "tsc"], here).text,
    );
  });

  test("the shown line is the line as it was written, with the values hidden", () => {
    expect(shownAs(["env", "A=1", "npx", "tsc", "a b"]).text).toBe(
      `env A=#${FAKE_DIGEST("1")} npx tsc a b`,
    );
  });

  test("a digest is asked for only when there is a value to hide", () => {
    const asked: string[] = [];
    const digest = (value: string) => {
      asked.push(value);
      return "d";
    };
    displayOf(hideLine(lineOf(["npx", "tsc", "--noEmit", "A="]), digest));
    expect(asked).toEqual([]);
  });

  test("the program stays in its place in a shape, behind the variables it is given", () => {
    const shape = (...command: string[]) => shapeOf(taskFor(command, here).text);
    expect(shape("env", "A=1", "./a.sh", "x.ts")).not.toBe(shape("env", "A=1", "./b.sh", "x.ts"));
    expect(shape("env", "A=1", "./a.sh", "x.ts")).toBe(shape("env", "A=1", "./a.sh", "y.ts"));
    expect(shape("env", "A=1", "tsc", "x.ts")).not.toBe(shape("env", "A=12", "tsc", "x.ts"));
  });
});
