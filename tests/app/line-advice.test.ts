import { expect, test } from "bun:test";
import type { FolderReads } from "../../src/app/known-command.ts";
import { adviceOnDirect, adviceOnQueued, type Started } from "../../src/app/line-advice.ts";
import { lineOf } from "../../src/app/line-of.ts";
import { refusalsOn } from "../../src/app/refusals-on.ts";
import { NO_PAST } from "../../src/domain/estimate.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { askedOf } from "../../src/domain/queued-form.ts";
import { simpleCommands } from "../../src/domain/shell-line.ts";
import { FAKE_DIGEST } from "../support.ts";

/** The folders looked at while `judge` runs, the most looks that were under way at once, and how many it answers. */
async function looksOf(judge: (read: FolderReads) => Promise<readonly unknown[]>) {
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
  const answered = (await judge(read)).length;
  return { looked, most, answered };
}

const looksFor = (commands: readonly Started[], inside = false) =>
  looksOf((read) =>
    adviceOnDirect(
      commands,
      [],
      () => NO_PAST,
      capacityOf({ memory: 16, cores: 10 }, "balanced"),
      FAKE_DIGEST,
      { caller: "menisk run --", person: refusalsOn(undefined, [], {}), inside: () => inside },
      read,
    ),
  );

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
  expect(await looksFor(commands)).toEqual({ looked: ["/a", "/b"], most: 1, answered: 4 });
});

test.each([
  ["inside a job", "npm test", true],
  ["already behind the caller", "menisk run -- npm test", false],
])("a command %s is silenced without a look at its folder", async (_, line, inside) => {
  const found = await looksFor(commandsOf(line), inside);
  expect(found).toEqual({ looked: [], most: 0, answered: 1 });
});

test.each([
  ["cd . && npx tsc;", "/w"],
  ["cd a; pytest; cd ..;", "/w/a"],
  ["cd ./a/../a/ && pytest; cd /w;", "/w/a"],
])("`%s` over and over is one folder", async (piece, folder) => {
  const found = await looksFor(commandsOf(piece.repeat(40)));
  expect(found).toEqual({ looked: [folder], most: 1, answered: 40 });
});

test("many folders are looked at one at a time", async () => {
  const line = Array.from({ length: 40 }, (_, at) => `cd /w/${at} && pytest`).join("; ");
  const found = await looksFor(commandsOf(line));
  expect([found.looked.length, found.most]).toEqual([40, 1]);
});

test.each([
  ["one folder", () => "cd . && menisk run -- git push", 1],
  ["many folders", (at: number) => `cd /w/${at} && menisk run -- git push`, 40],
])("40 queued forms in %s give one look at each, one at a time", async (_, piece, folders) => {
  const line = Array.from({ length: 40 }, (_, at) => piece(at)).join("; ");
  const queued = askedOf(line, simpleCommands(line, "/w")).flatMap(
    ({ command: { words, folder }, queued }) =>
      queued
        ? [
            {
              line: lineOf(words),
              folder,
              asked: queued.asked,
              runs: lineOf(queued.runs),
              ruledBy: { pattern: "git push *", source: "settings.json" },
            },
          ]
        : [],
  );
  const found = await looksOf((read) => adviceOnQueued(queued, [], read));
  expect([found.looked.length, found.most, found.answered]).toEqual([folders, 1, 40]);
});
