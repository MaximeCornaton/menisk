import { expect, test } from "bun:test";
import { delimiter, join } from "node:path";
import { isInPath } from "../../src/cli/program-words.ts";

const home = join("/", "home", "a");

test("the folder of the program is found among the folders of the PATH, whatever the separator", () => {
  const folder = join(home, ".local", "bin");
  expect(isInPath(["/usr/bin", folder].join(delimiter), folder)).toBe(true);
  expect(isInPath(["/usr/bin", `${folder}/`].join(delimiter), folder)).toBe(true);
  expect(isInPath("/usr/bin", folder)).toBe(false);
  expect(isInPath(undefined, folder)).toBe(false);
  expect(isInPath(`${delimiter}${delimiter}`, folder)).toBe(false);
});
