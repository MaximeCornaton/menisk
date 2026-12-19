import { expect, test } from "bun:test";
import { below } from "../../src/domain/folder.ts";

test("a path below a folder is told by what follows the folder", () => {
  expect(below("/home/a/.claude", "/home/a", false)).toBe("/.claude");
  expect(below("/home/a", "/home/a", false)).toBe("");
  expect(below("/home/a/", "/home/a/", false)).toBe("");
});

test("a folder is a boundary: a longer name is not below it", () => {
  expect(below("/home/ab/.claude", "/home/a", false)).toBeUndefined();
  expect(below("C:\\Users\\ab\\x", "C:\\Users\\a", true)).toBeUndefined();
});

test("on Windows either separator and either case name the same folder", () => {
  expect(below("c:\\users\\A\\.local\\bin", "C:\\Users\\a", true)).toBe("\\.local\\bin");
  expect(below("C:/Users/a/x", "C:\\Users\\a", true)).toBe("/x");
  expect(below("C:\\Users\\a\\x", "C:\\Users\\a\\", true)).toBe("\\x");
});

test("elsewhere the case is the name", () => {
  expect(below("/Home/a/x", "/home/a", false)).toBeUndefined();
});
