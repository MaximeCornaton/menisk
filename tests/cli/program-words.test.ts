import { expect, test } from "bun:test";
import { delimiter, join } from "node:path";
import { isInPath } from "../../src/cli/program-words.ts";

const home = join("/", "home", "a");

test("the folder of the program is found among the folders of the PATH, whatever the separator", () => {
  const folder = join(home, ".local", "bin");
  expect(isInPath(["/usr/bin", folder].join(delimiter), home)).toBe(true);
  expect(isInPath(["/usr/bin", `${folder}/`].join(delimiter), home)).toBe(true);
  expect(isInPath("/usr/bin", home)).toBe(false);
  expect(isInPath(undefined, home)).toBe(false);
  expect(isInPath(`${delimiter}${delimiter}`, home)).toBe(false);
});
