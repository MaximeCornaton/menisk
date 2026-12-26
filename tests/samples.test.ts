import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MORE } from "../site/build/shown.ts";
import { docIn } from "../site/text/docs/index.ts";
import type { Block } from "../site/text/docs/types.ts";
import { LANGUAGE_CODES } from "../site/text/words.ts";
import { parseRules } from "../src/adapters/rules-file.ts";
import type { QueueStatus } from "../src/app/queue-status.ts";
import type { TokenReport } from "../src/app/token-report.ts";
import { COMMANDS } from "../src/cli/commands.ts";
import { explainReport } from "../src/cli/explain.ts";
import { HISTORY_DEFAULTS, historyDoc } from "../src/cli/history.ts";
import { statusPages } from "../src/cli/status.ts";
import type { Doc } from "../src/cli/terminal/blocks.ts";
import { adviceBlocks } from "../src/cli/token-advice.ts";
import { TOKENS_DEFAULTS, tokensDoc } from "../src/cli/tokens.ts";
import { updatingDoc } from "../src/cli/update.ts";
import { noticeOf } from "../src/cli/update-notice.ts";
import { programVersion, versionNumber } from "../src/cli/version.ts";
import { NO_PAST } from "../src/domain/estimate.ts";
import { type Finished, summarize } from "../src/domain/history.ts";
import { capacityOf } from "../src/domain/machine.ts";
import type { Lane } from "../src/domain/queue.ts";
import { MINUTE, SECOND } from "../src/domain/units.ts";
import { job, screen } from "./cli/fixtures.ts";
import { FAKE_DIGEST, placed, spanOf } from "./support.ts";
import { atTerminal, piped } from "./terminal.ts";

/*
 * The guide (docs/usage.md) and the usage page of the site are held sample by sample, in order. A sample is what
 * follows a `$ ` line in a code block, a block without one, or a command of a list of commands. Each is listed with
 * what holds it: the lines the program gives from one invented machine (all of them, or their beginning followed by
 * `MORE`, which never stands for a notice), a command to type with nothing below it, the rules example that the
 * program reads, or a file of another program's permission rules, which `docs.test.ts` holds. A command of `menisk`
 * to type is one the program has. Code in running text, tables and labels is not held here.
 *
 * The machine is not the one of `cli/fixtures.ts`, which is loaded on purpose (short of memory, long lines, a
 * priority) to try the renderers: a reader of the guide is shown a quiet one.
 */

/** The width of the terminal the samples are drawn for. */
const SAMPLE_COLUMNS = 100;
const PROMPT = "$ ";
const MARKDOWN_CODE = "    ";
const MARKDOWN_FENCE = /^\s*(`{3,}|~{3,})/;
const MARKDOWN_QUOTE = /^> ?/;
/** The home of a person who wrote no rule: nothing lies there. */
const HOME = join(import.meta.dir, "no-such-home");
const RULES_FILE = join(HOME, ".menisk", "rules.json");

const drawn = (doc: Doc): string[] =>
  atTerminal(doc, { columns: SAMPLE_COLUMNS, plain: true, home: HOME }).split("\n");

const capacity = capacityOf({ memory: 16, cores: 10 });
const machine = (
  large: Pick<QueueStatus["lanes"][number], "running" | "waiting">,
): QueueStatus => ({
  capacity,
  pressure: "normal",
  lanes: [
    { lane: "small", running: [], waiting: [] },
    { lane: "large", ...large },
  ],
});
const idle = machine({ running: [], waiting: [] });

const NAMED_SESSION = 48213;
const projectAt = (name: string) => join(HOME, "DEV", name);
const busy = machine({
  running: [
    {
      ...job(100, NAMED_SESSION, "pnpm type-check", projectAt("api")),
      startedAt: 0,
      ran: 4 * MINUTE + 42 * SECOND,
      used: 3.7,
      usedComplete: true,
    },
  ],
  waiting: placed([
    {
      ...job(101, 70112, "pnpm build", projectAt("web")),
      waited: 30 * MINUTE + 8 * SECOND,
      estimate: 7,
    },
  ]),
});
const names = new Map([[NAMED_SESSION, "api migration"]]);

const explained = await explainReport(["pnpm", "type-check"], {
  path: join(import.meta.dir, ".."),
  pastOf: () => NO_PAST,
  capacity,
  digest: FAKE_DIGEST,
  file: RULES_FILE,
});
const pages = statusPages(undefined, RULES_FILE);

const runs = (count: number, lane: Lane, klass: string, ran: number, size: number): Finished[] =>
  Array.from({ length: count }, () => ({
    class: klass,
    lane,
    outcome: "passed",
    waited: spanOf(0),
    ran: spanOf(ran),
    peak: size,
    estimate: size,
  }));
const day = summarize([
  ...runs(8, "small", "lint", 12 * SECOND, 0.4),
  ...runs(10, "large", "type-check", 90 * SECOND, 4),
]);

const spent = {
  calls: 6,
  cost: { input: 0, cacheRead: 0.063_8, cacheWrite: 0.059_4, output: 0.096_8 },
  context: 55_000,
  rebuilt: { expired: 0, changed: 0 },
  pricedAs: {},
  rebuiltEstimated: { expired: false, changed: false },
  unpriced: 0,
  unpricedModels: [],
};
const consumed: TokenReport = {
  total: spent,
  groups: [{ key: "a1b2c3d4e5", label: "api migration", usage: spent }],
  oneHourCache: [],
};
/** What the guide shows of the advice: an agent and a main conversation, whose words differ. */
const ADVISED: TokenReport["oneHourCache"] = [
  { type: "builder", kind: "subagent", paid: 310, saving: 52.4, estimated: false },
  { type: "main session", kind: "session", paid: 96, saving: 14.2, estimated: false },
];
const advice = drawn(adviceBlocks(ADVISED, TOKENS_DEFAULTS.days));
interface Sample {
  /** The command after its `$ `, or the first line of a block that shows none. */
  shown: string;
  lines: string[];
}

const trimmed = (lines: readonly string[]) =>
  lines.slice(0, lines.findLastIndex((line) => line !== "") + 1);

/** The samples of a code block: what follows each `$ ` line up to the next one, or the whole block without any. */
function samplesOf(block: readonly string[]): Sample[] {
  const lines = trimmed(block);
  const [first] = lines;
  if (first === undefined) return [];
  if (!first.startsWith(PROMPT) && !lines.some((line) => line.startsWith(PROMPT)))
    return [{ shown: first, lines }];
  const samples: Sample[] = [];
  for (const line of lines) {
    if (line.startsWith(PROMPT)) samples.push({ shown: line.slice(PROMPT.length), lines: [] });
    else if (samples.length === 0) samples.push({ shown: line, lines: [line] });
    else samples.at(-1)?.lines.push(line);
  }
  return samples.map(({ shown, lines }) => ({ shown, lines: trimmed(lines) }));
}

/** The code blocks of a page of Markdown, fenced or indented: a blank line stays inside one, any other ends it. */
function markdownSamples(text: string): Sample[] {
  const blocks: string[][] = [[]];
  /** The mark that opened the fence the line is in, empty outside of one: only its own kind closes it. */
  let fence = "";
  for (const line of text.split("\n").map((line) => line.replace(MARKDOWN_QUOTE, ""))) {
    const mark = MARKDOWN_FENCE.exec(line)?.[1];
    if (mark?.startsWith(fence)) {
      fence = fence === "" ? mark : "";
      blocks.push([]);
    } else if (fence !== "") blocks.at(-1)?.push(line);
    else if (line.startsWith(MARKDOWN_CODE)) blocks.at(-1)?.push(line.slice(MARKDOWN_CODE.length));
    else if (line === "") blocks.at(-1)?.push(line);
    else blocks.push([]);
  }
  return blocks.flatMap((block) => samplesOf(block.slice(block.findIndex((line) => line !== ""))));
}

function blockSamples(block: Block): Sample[] {
  if (block.kind === "terminal") return samplesOf(block.lines);
  if (block.kind === "commands")
    return block.items.map(({ command, lines = [] }) => ({ shown: command, lines }));
  return block.kind === "details" ? block.blocks.flatMap(blockSamples) : [];
}

/** What holds one sample to the truth. */
type Check = (sample: Sample) => void;

/** What the program prints for a sample: all its lines, or their beginning and then `MORE`. */
const printed =
  (output: string[]): Check =>
  ({ shown, lines }) => {
    if (lines.at(-1) !== MORE) return expect(lines, shown).toEqual(output);
    const beginning = lines.slice(0, -1);
    const rest = output.slice(beginning.length);
    expect(beginning.length, `${shown} shows nothing`).toBeGreaterThan(0);
    expect(rest.length, `${shown} is cut and nothing is left`).toBeGreaterThan(0);
    expect(beginning, shown).toEqual(output.slice(0, beginning.length));
    for (const notice of notices) expect(rest, `${shown} cuts a notice`).not.toContain(notice);
  };
/** A command to type: nothing stands below it, and one of `menisk` is in the table of the program's commands. */
const typed: Check = ({ shown, lines }) => {
  expect([[], [shown]], shown).toContainEqual(lines);
  const [program, name = ""] = shown.split(" ");
  if (program === "menisk")
    expect(Object.hasOwn(COMMANDS, name), `menisk has no command ${name}`).toBe(true);
};
/** The permission rules of an agent, in its own file and its own syntax: `docs.test.ts` holds them. */
const permissions: Check = () => {};
/** The example of `rules.json`: the program reads it. */
const rulesExample: Check = ({ lines }) =>
  expect(parseRules(lines.join("\n")).rules).not.toHaveLength(0);

/** The samples a page must hold, in the order it shows them, each with what holds it. */
type Expected = [shown: string, check: Check][];

const version = drawn(programVersion().doc).map((line) => line.replace(versionNumber, "<version>"));
/** After its first line, `update` shows what the installer prints, which the program does not draw: a sample stops there. */
const INSTALLER_OUTPUT = "the lines of the installer";
const updating = [...drawn(updatingDoc("<yours>", "<latest>")), INSTALLER_OUTPUT];
const newer = drawn([noticeOf("<latest>")]).map((line) => line.replace(versionNumber, "<yours>"));
/** The lines a person must read, whatever else a sample leaves out. */
const notices = [...drawn(pages.rules ? [pages.rules] : []), ...newer];
const idleStatus = drawn(pages.printed(idle, new Map()));
const explanation = drawn(explained.doc);

const INSTALL_LINE =
  "curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh";

/** The files of permission rules, one for each agent that has them. */
const PERMISSIONS: Expected = [
  ['"permissions": {', permissions],
  [
    'prefix_rule(pattern = ["menisk", "run", "--", "npm", "install"], decision = "forbidden")',
    permissions,
  ],
  ["[[rule]]", permissions],
];

const UNINSTALL: Expected = [
  ["menisk uninstall", typed],
  ["rm ~/.local/bin/menisk", typed],
  ["rm -r ~/.menisk", typed],
];

const GUIDE: Expected = [
  [INSTALL_LINE, typed],
  ["menisk --version", printed(version)],
  ["menisk status", printed(idleStatus)],
  ...PERMISSIONS,
  ["menisk run -- pnpm type-check", typed],
  ["menisk status --live", printed(drawn(pages.live(screen)))],
  [
    "menisk status | cat",
    printed(piped(pages.printed(busy, new Map()), { home: HOME }).split("\n")),
  ],
  ["menisk explain -- pnpm type-check", printed(explanation)],
  ["menisk history", printed(drawn(historyDoc(day, HISTORY_DEFAULTS.days)))],
  ["menisk tokens", printed(drawn(tokensDoc(consumed, TOKENS_DEFAULTS)))],
  ["Advice", printed(advice)],
  ["{", rulesExample],
  ["menisk update", printed(updating)],
  [newer.join("\n"), printed(newer)],
  ...UNINSTALL,
];
const SITE: Expected = [
  [INSTALL_LINE, typed],
  ["menisk --version", printed(version)],
  ["menisk status", printed(idleStatus)],
  ...PERMISSIONS,
  ["menisk run -- pnpm type-check", typed],
  ["menisk status", printed(drawn(pages.printed(busy, names)))],
  ["menisk status --live", typed],
  ["menisk explain -- pnpm type-check", printed(explanation)],
  ["menisk history --days 3", printed(drawn(historyDoc(day, 3)))],
  [
    "menisk tokens --by agent",
    printed(drawn(tokensDoc(consumed, { ...TOKENS_DEFAULTS, split: "agent" }))),
  ],
  ["menisk install", typed],
  ["menisk update", typed],
  ["Advice", printed(advice)],
  ["{", rulesExample],
  ["menisk update", printed(updating)],
  ...UNINSTALL,
];

const siteSamples = (language: (typeof LANGUAGE_CODES)[number]) =>
  docIn(language, "usage").sections.flatMap(({ blocks }) => blocks.flatMap(blockSamples));

const PAGES: [page: string, expected: Expected, samples: Sample[]][] = [
  [
    "docs/usage.md",
    GUIDE,
    markdownSamples(readFileSync(join(import.meta.dir, "../docs/usage.md"), "utf8")),
  ],
  ...LANGUAGE_CODES.map((language): [string, Expected, Sample[]] => [
    `the usage page in ${language}`,
    SITE,
    siteSamples(language),
  ]),
];

describe("samples", () => {
  test.each(PAGES)("%s shows what the program prints", (_, expected, samples) => {
    expect(samples.map(({ shown }) => shown)).toEqual(expected.map(([shown]) => shown));
    for (const [at, sample] of samples.entries()) expected[at]?.[1](sample);
  });

  test("every language keeps the same lines of each sample", () => {
    const [first = [], ...others] = LANGUAGE_CODES.map(siteSamples);
    for (const samples of others) expect(samples).toEqual(first);
  });
});
