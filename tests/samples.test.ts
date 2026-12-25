import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { docIn } from "../site/text/docs/index.ts";
import type { Block } from "../site/text/docs/types.ts";
import { LANGUAGE_CODES } from "../site/text/words.ts";
import type { QueueStatus } from "../src/app/queue-status.ts";
import type { TokenReport } from "../src/app/token-report.ts";
import { explainReport } from "../src/cli/explain.ts";
import { historyDoc } from "../src/cli/history.ts";
import { statusPages } from "../src/cli/status.ts";
import type { Doc } from "../src/cli/terminal/blocks.ts";
import { tokensDoc } from "../src/cli/tokens.ts";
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
 * Every code block of the guide and of the usage page of the site is accounted for, in order: what a command prints
 * is what the program gives from one invented machine (its lines, or their beginning followed by `CUT`), and what
 * the program does not print says why it is left unheld.
 *
 * The machine is not the one of `cli/fixtures.ts`, which is loaded on purpose (short of memory, long lines, a
 * priority) to try the renderers: a reader of the guide is shown a quiet one.
 */

/** The width of the terminal the samples are drawn for. */
const SAMPLE_COLUMNS = 100;
/** The last line of a sample that shows only the beginning of an output. */
const CUT = "…";
const PROMPT = "$ ";
const MARKDOWN_CODE = "    ";
const MARKDOWN_FENCE = /^\s*```/;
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
  unpriced: 0,
};
const consumed: TokenReport = {
  total: spent,
  groups: [{ key: "a1b2c3d4e5", label: "api migration", usage: spent }],
};
const TOKEN_DAYS = 7;
const TOP = 10;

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
  return samples
    .map(({ shown, lines }) => ({ shown, lines: trimmed(lines) }))
    .filter(({ lines }) => lines.length > 0);
}

/** The code blocks of a page of Markdown, fenced or indented: a blank line stays inside one, any other ends it. */
function markdownSamples(text: string): Sample[] {
  const blocks: string[][] = [[]];
  let fenced = false;
  for (const line of text.split("\n").map((line) => line.replace(MARKDOWN_QUOTE, ""))) {
    if (MARKDOWN_FENCE.test(line)) {
      fenced = !fenced;
      blocks.push([]);
    } else if (fenced) blocks.at(-1)?.push(line);
    else if (line.startsWith(MARKDOWN_CODE)) blocks.at(-1)?.push(line.slice(MARKDOWN_CODE.length));
    else if (line === "") blocks.at(-1)?.push(line);
    else blocks.push([]);
  }
  return blocks.flatMap((block) => samplesOf(block.slice(block.findIndex((line) => line !== ""))));
}

function blockSamples(block: Block): Sample[] {
  if (block.kind === "terminal") return samplesOf(block.lines);
  if (block.kind === "commands")
    return block.items.flatMap(({ command, lines }) => (lines ? [{ shown: command, lines }] : []));
  return block.kind === "details" ? block.blocks.flatMap(blockSamples) : [];
}

/** Why the program does not print a block. */
interface Unheld {
  reason: string;
}
const FILE: Unheld = { reason: "what a person writes in a file" };
const SHELL: Unheld = { reason: "a line to type, with nothing printed below it" };

/** The blocks a page must hold, in the order it shows them, each with what the program prints. */
type Expected = [shown: string, output: string[] | Unheld][];

const version = drawn(programVersion().doc).map((line) => line.replace(versionNumber, "<version>"));
/** After its first line, `update` shows what the installer prints, which the program does not draw: a sample stops there. */
const INSTALLER_OUTPUT = "the lines of the installer";
const updating = [...drawn(updatingDoc("<yours>", "<latest>")), INSTALLER_OUTPUT];
const newer = drawn([noticeOf("<latest>")]).map((line) => line.replace(versionNumber, "<yours>"));
const idleStatus = drawn(pages.printed(idle, new Map()));
const explanation = drawn(explained.doc);

/** The four files of permission rules, one for each agent that has them. */
const PERMISSIONS: Expected = [
  ['"permissions": {', FILE],
  [
    'prefix_rule(pattern = ["menisk", "run", "--", "npm", "install"], decision = "forbidden")',
    FILE,
  ],
  ["[[rule]]", FILE],
];

const GUIDE: Expected = [
  [
    "curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh",
    SHELL,
  ],
  ["menisk --version", version],
  ["menisk status", idleStatus],
  ...PERMISSIONS,
  ["menisk status --live", drawn(pages.live(screen))],
  ["menisk status | cat", piped(pages.printed(busy, new Map()), { home: HOME }).split("\n")],
  ["menisk explain -- pnpm type-check", explanation],
  ["menisk history", drawn(historyDoc(day, 1))],
  ["menisk tokens", drawn(tokensDoc(consumed, { days: TOKEN_DAYS, split: "session", top: TOP }))],
  ["{", FILE],
  ["menisk update", updating],
  [newer.join("\n"), newer],
];
const SITE: Expected = [
  ["menisk --version", version],
  ["menisk status", idleStatus],
  ...PERMISSIONS,
  ["menisk status", drawn(pages.printed(busy, names))],
  ["menisk explain -- pnpm type-check", explanation],
  ["menisk history --days 3", drawn(historyDoc(day, 3))],
  [
    "menisk tokens --by agent",
    drawn(tokensDoc(consumed, { days: TOKEN_DAYS, split: "agent", top: TOP })),
  ],
  ["{", FILE],
  ["menisk update", updating],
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
    for (const [at, { shown, lines }] of samples.entries()) {
      const output = expected[at]?.[1];
      if (!output || "reason" in output) continue;
      if (lines.at(-1) !== CUT) expect(lines, shown).toEqual(output);
      else {
        const beginning = lines.slice(0, -1);
        expect(beginning.length, `${shown} shows nothing`).toBeGreaterThan(0);
        expect(output.length, `${shown} is cut and nothing is left`).toBeGreaterThan(
          beginning.length,
        );
        expect(beginning, shown).toEqual(output.slice(0, beginning.length));
      }
    }
  });

  test("every language keeps the same lines of each sample", () => {
    const [first = [], ...others] = LANGUAGE_CODES.map(siteSamples);
    for (const samples of others) expect(samples).toEqual(first);
  });
});
