import { expect, test } from "bun:test";
import type { FolderReads } from "../../src/app/known-command.ts";
import {
  type Asking,
  adviceOnDirect,
  adviceOnQueued,
  explainLine,
} from "../../src/app/line-advice.ts";
import { commandsOf, goingAround, lineOf, type Started } from "../../src/app/line-of.ts";
import { type RefusalsOn, refusalsOn } from "../../src/app/refusals-on.ts";
import { NO_PAST } from "../../src/domain/estimate.ts";
import { capacityOf } from "../../src/domain/machine.ts";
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

const MACHINE = capacityOf({ memory: 16, cores: 10 }, "balanced");
const askedFrom = (inside: boolean): Asking => ({
  caller: "menisk run --",
  person: refusalsOn(undefined, [], {}),
  inside: () => inside,
});

const looksFor = (commands: readonly Started[], inside = false) =>
  looksOf((read) =>
    adviceOnDirect(commands, [], () => NO_PAST, MACHINE, FAKE_DIGEST, askedFrom(inside), read),
  );

/** A person with one rule, which speaks of every command. */
const SPEAKS: RefusalsOn = {
  folders: [],
  speakOf: () => ({ pattern: "git push *", source: "settings.json" }),
  unread: () => [],
};

/** The commands of a line that starts in `/w`. No build of the hook is ever given such a line. */
const inW = (line: string) => commandsOf(line, "/w");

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
  const found = await looksFor(inW(line), inside);
  expect(found).toEqual({ looked: [], most: 0, answered: 1 });
});

test.each([
  ["cd . && npx tsc;", "/w"],
  ["cd a; pytest; cd ..;", "/w/a"],
  ["cd ./a/../a/ && pytest; cd /w;", "/w/a"],
])("`%s` over and over is one folder", async (piece, folder) => {
  const found = await looksFor(inW(piece.repeat(40)));
  expect(found).toEqual({ looked: [folder], most: 1, answered: 40 });
});

test("many folders are looked at one at a time", async () => {
  const line = Array.from({ length: 40 }, (_, at) => `cd /w/${at} && pytest`).join("; ");
  const found = await looksFor(inW(line));
  expect([found.looked.length, found.most]).toEqual([40, 1]);
});

test.each([
  ["one folder", () => "cd . && menisk run -- git push", 1],
  ["many folders", (at: number) => `cd /w/${at} && menisk run -- git push`, 40],
])("40 queued forms in %s give one look at each, one at a time", async (_, piece, folders) => {
  const line = Array.from({ length: 40 }, (_, at) => piece(at)).join("; ");
  const queued = goingAround(inW(line), SPEAKS);
  const found = await looksOf((read) => adviceOnQueued(queued, [], read));
  expect([found.looked.length, found.most, found.answered]).toEqual([folders, 1, 40]);
});

test.each([
  ["told of", "cd /w/a && pytest; cd /w/b && pytest"],
  ["told of none", "cd /w/a && echo a; cd /w/b && echo b"],
])("explain looks once at each folder of a line it is %s", async (_, piece) => {
  const line = Array.from({ length: 10 }, () => piece).join("; ");
  const found = await looksOf((read) =>
    explainLine(inW(line), [], () => NO_PAST, MACHINE, FAKE_DIGEST, askedFrom(false), read),
  );
  expect(found).toEqual({ looked: ["/w/a", "/w/b"], most: 1, answered: 20 });
});

test("explain asks the history only of the commands it speaks of, as the hook does", async () => {
  const asked: string[] = [];
  const pastOf = (task: string) => {
    asked.push(task);
    return NO_PAST;
  };
  const read: FolderReads = async (path) => ({
    top: undefined,
    repository: undefined,
    folder: path,
    place: { isFolder: () => false, repositoryHas: () => false },
  });
  const line = "curl http://localhost && npx tsc";
  await explainLine(inW(line), [], pastOf, MACHINE, FAKE_DIGEST, askedFrom(false), read);
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.join()).not.toContain("curl");
});
