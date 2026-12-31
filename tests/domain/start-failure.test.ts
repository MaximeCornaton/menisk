import { expect, test } from "bun:test";
import { type FailedStart, startFailure } from "../../src/domain/start-failure.ts";

const failed: FailedStart = {
  folder: "/work/shop",
  folderState: "open",
  command: ["tsc", "--noEmit"],
  missing: false,
  code: "ENOENT",
};
const line = (why: string) => `the command was not started: ${why}`;

test.each<[string, Partial<FailedStart>, "catchAll" | "notExecutable" | "notFound", string]>([
  ["a folder that is gone", { folderState: "gone" }, "catchAll", "the folder /work/shop is gone"],
  [
    "a folder that cannot be entered",
    { folderState: "shut", code: "EACCES" },
    "catchAll",
    "the folder /work/shop cannot be entered",
  ],
  [
    // In such a folder the system blames the program, which may well be there.
    "a folder that is gone, whatever is said of the program",
    { folderState: "gone", missing: true },
    "catchAll",
    "the folder /work/shop is gone",
  ],
  ["a program that is not there", { missing: true }, "notFound", "tsc is not found"],
  [
    "a program that is there and cannot be run",
    { code: "EACCES" },
    "notExecutable",
    "tsc cannot be run (EACCES)",
  ],
  [
    "names with line breaks are said on one line",
    { command: ["a\nb"], missing: true },
    "notFound",
    "a b is not found",
  ],
  [
    "a variable typed where the program goes is named, with where it belongs, and no value",
    { command: ["API_TOKEN=fake", "npx", "tsc"], missing: true },
    "notFound",
    "API_TOKEN is a variable, not a program: put it before menisk, or after env",
  ],
])("%s", (_name, facts, ending, why) => {
  expect(startFailure({ ...failed, ...facts })).toEqual({ ending, said: line(why) });
});
