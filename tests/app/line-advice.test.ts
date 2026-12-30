import { expect, test } from "bun:test";
import type { FolderReads } from "../../src/app/known-command.ts";
import {
  type Asking,
  adviceOnDirect,
  adviceOnQueued,
  explainLine,
} from "../../src/app/line-advice.ts";
import { lineJudge, queueJudge } from "../../src/app/line-judge.ts";
import { commandsOf, goingAround, lineOf, type Started } from "../../src/app/line-of.ts";
import type { QueueReads } from "../../src/app/queue-view.ts";
import { type RefusalsOn, refusalsOn } from "../../src/app/refusals-on.ts";
import { NO_PAST } from "../../src/domain/estimate.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import type { Rule } from "../../src/domain/rule.ts";
import { FAKE_DIGEST } from "../support.ts";

/** A folder outside of any repository. */
const nowhereRead: FolderReads = async (path) => ({
  top: undefined,
  repository: undefined,
  folder: path,
  place: { isFolder: () => false, repositoryHas: () => false },
});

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
    return nowhereRead(path);
  };
  const answered = (await judge(read)).length;
  return { looked, most, answered };
}

const QUEUE: QueueReads = {
  pastOf: () => NO_PAST,
  limits: capacityOf({ memory: 16, cores: 10 }, "balanced"),
  digest: FAKE_DIGEST,
};
const askedFrom = (inside: boolean): Asking => ({
  caller: "menisk run --",
  person: refusalsOn(undefined, [], {}),
  inside: () => inside,
});

const looksFor = (commands: readonly Started[], inside = false) =>
  looksOf((read) => adviceOnDirect(commands, queueJudge([], QUEUE, read), askedFrom(inside)));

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

test("a command in a folder that only the shell knows is judged in none of the person's", async () => {
  const found = await looksFor(inW('cd "$X" && pytest'));
  expect(found).toEqual({ looked: ["/"], most: 1, answered: 1 });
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
  const found = await looksOf((read) => adviceOnQueued(queued, lineJudge([], read)));
  expect([found.looked.length, found.most, found.answered]).toEqual([folders, 1, 40]);
});

test.each([
  ["told of", "cd /w/a && pytest; cd /w/b && pytest"],
  ["told of none", "cd /w/a && echo a; cd /w/b && echo b"],
])("explain looks once at each folder of a line it is %s", async (_, piece) => {
  const line = Array.from({ length: 10 }, () => piece).join("; ");
  const found = await looksOf((read) =>
    explainLine(inW(line), queueJudge([], QUEUE, read), askedFrom(false)),
  );
  expect(found).toEqual({ looked: ["/w/a", "/w/b"], most: 1, answered: 20 });
});

const RULE = { class: "c", why: "w", match: /^npm publish/, cost: 4, timeout: 5, cached: false };
const REFUSED: Rule = { ...RULE, refused: "always" };

/** What `explain` says of a line that starts in `/w`, no folder being in a repository, and what it asks the history. */
async function explainedOf(line: string, person?: RefusalsOn) {
  const asked: string[] = [];
  const pastOf = (task: string) => {
    asked.push(task);
    return NO_PAST;
  };
  const judge = queueJudge([REFUSED], { ...QUEUE, pastOf }, nowhereRead);
  const asking = askedFrom(false);
  const explained = await explainLine(inW(line), judge, person ? { ...asking, person } : asking);
  return { asked, explained, named: explained.map((one) => one.line.raw.join(" ")) };
}

test("explain asks the history once of a command it speaks of, and of no other", async () => {
  const { asked, named } = await explainedOf("curl http://localhost && npx tsc");
  expect(named).toEqual(["npx tsc"]);
  expect(asked).toEqual([expect.stringContaining("tsc")]);
});

test("explain speaks of a refused command alone, the rest of its line being told of nothing", async () => {
  expect((await explainedOf("npm publish && echo a")).named).toEqual(["npm publish"]);
});

test("explain says of a queued form around a rule what is known of the command it runs, where it runs", async () => {
  const { explained, asked } = await explainedOf("cd web && menisk run -- npm publish", SPEAKS);
  expect(explained.map(({ rule, location }) => [rule, location.folder])).toEqual([
    [REFUSED, "/w/web"],
  ]);
  expect(asked).toHaveLength(1);
});

test("explain speaks of each queued form around a rule", async () => {
  const { named } = await explainedOf("menisk run -- git push a; menisk run -- git push b", SPEAKS);
  expect(named).toEqual(["menisk run -- git push a", "menisk run -- git push b"]);
});
