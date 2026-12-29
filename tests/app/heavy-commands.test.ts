import { expect, test } from "bun:test";
import { heavyCommands, type Started } from "../../src/app/heavy-commands.ts";
import type { FolderReads } from "../../src/app/known-command.ts";
import { lineOf } from "../../src/app/line-of.ts";
import { refusalsOn } from "../../src/app/refusals-on.ts";
import { NO_PAST } from "../../src/domain/estimate.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { simpleCommands } from "../../src/domain/shell-line.ts";
import { FAKE_DIGEST } from "../support.ts";

/** The folders the hook looks at for these commands, and the most looks that were under way at once. */
async function looksFor(commands: readonly Started[]) {
  const looked: string[] = [];
  let alive = 0;
  let most = 0;
  const read: FolderReads = async (path) => {
    looked.push(path);
    most = Math.max(most, ++alive);
    await Promise.resolve();
    alive--;
    const place = { isFolder: () => false, repositoryHas: () => false };
    return { top: undefined, repository: undefined, folder: path, place };
  };
  const heavy = await heavyCommands(
    commands,
    [],
    () => NO_PAST,
    capacityOf({ memory: 16, cores: 10 }, "balanced"),
    FAKE_DIGEST,
    refusalsOn(undefined, [], {}),
    read,
  );
  return { looked, most, heavy: heavy.length };
}

/** As the hook reads a line that starts in `/w`. No build of the hook is ever given such a line. */
const commandsOf = (line: string): Started[] =>
  simpleCommands(line, "/w").map(({ words, folder }) => ({
    line: lineOf(words),
    folder,
    asked: { line, command: words.join(" ") },
  }));

test("each folder of a line is looked at once, however many of its commands start there", async () => {
  const line = lineOf(["cargo", "test"]);
  const commands = ["/a", "/a", "/b", "/a"].map((folder) => ({
    line,
    folder,
    asked: { line: "cargo test", command: "cargo test" },
  }));
  expect(await looksFor(commands)).toEqual({ looked: ["/a", "/b"], most: 1, heavy: 4 });
});

test.each([
  ["cd . && npx tsc;", "/w"],
  ["cd a; pytest; cd ..;", "/w/a"],
  ["cd ./a/../a/ && pytest; cd /w;", "/w/a"],
])("`%s` over and over is one folder", async (piece, folder) => {
  const found = await looksFor(commandsOf(piece.repeat(40)));
  expect(found).toEqual({ looked: [folder], most: 1, heavy: 40 });
});

test("many folders are looked at one at a time", async () => {
  const line = Array.from({ length: 40 }, (_, at) => `cd /w/${at} && pytest`).join("; ");
  const found = await looksFor(commandsOf(line));
  expect([found.looked.length, found.most]).toEqual([40, 1]);
});
