import { describe, expect, test } from "bun:test";
import { readSourceTree } from "./source-tree.ts";

describe("the tree of sources", () => {
  const tree = readSourceTree(import.meta.dir, "tests", (name) => name === "until.ts");

  test("it holds the files it was asked to keep, and says each one's text", () => {
    expect(tree.files.map(({ name }) => name)).toEqual(["until.ts"]);
    expect(tree.files.map(({ source }) => source)).toEqual([tree.sourceOf("until.ts")]);
  });

  test("its files are in the order of their names, not in that of the disk", () => {
    const names = readSourceTree(import.meta.dir, "tests", (name) =>
      name.endsWith(".ts"),
    ).files.map(({ name }) => name);
    expect(names).toEqual(names.toSorted());
  });

  test("a name that is not one of its files is refused, not read as empty", () => {
    expect(() => tree.sourceOf("nothing.ts")).toThrow("nothing.ts is not a file of tests");
  });

  test("what is derived from the files is asked by the same names, and refused the same way", () => {
    const lengthOf = tree.derive(({ source }) => source.length);
    expect(lengthOf("until.ts")).toBe(tree.sourceOf("until.ts").length);
    expect(() => lengthOf("nothing.ts")).toThrow("nothing.ts is not a file of tests");
  });
});
