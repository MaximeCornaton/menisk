import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { docIn } from "../site/text/docs/index.ts";
import type { Block } from "../site/text/docs/types.ts";
import { LANGUAGE_CODES } from "../site/text/words.ts";
import type { QueueStatus } from "../src/app/queue-status.ts";
import type { TokenReport } from "../src/app/token-report.ts";
import { explainDoc } from "../src/cli/explain.ts";
import { historyDoc } from "../src/cli/history.ts";
import { statusDoc } from "../src/cli/status.ts";
import { threadsDoc } from "../src/cli/status-threads.ts";
import type { Doc } from "../src/cli/terminal/blocks.ts";
import { tokensDoc } from "../src/cli/tokens.ts";
import { DEFAULT_RULES } from "../src/domain/default-rules.ts";
import { basisOf, estimate, NO_PAST } from "../src/domain/estimate.ts";
import { type Finished, summarize } from "../src/domain/history.ts";
import { capacityOf } from "../src/domain/machine.ts";
import { type Lane, laneOf } from "../src/domain/queue.ts";
import { MINUTE, SECOND } from "../src/domain/units.ts";
import { job, screen } from "./cli/fixtures.ts";
import { placed, spanOf } from "./support.ts";
import { atTerminal, piped } from "./terminal.ts";

/*
 * Every sample that the guide and the site show of `status`, `explain`, `history` and `tokens` is what the program
 * draws from one invented machine: its lines, or their beginning followed by `CUT`.
 */

/** The width of the terminal the samples are drawn for. */
const SAMPLE_COLUMNS = 100;
/** The last line of a sample that shows only the beginning of an output. */
const CUT = "...";
const PROMPT = "$ ";
const MARKDOWN_CODE = "    ";
const CHECKED = /^menisk (status|explain|history|tokens)\b/;

const drawn = (doc: Doc): string[] =>
  atTerminal(doc, { columns: SAMPLE_COLUMNS, plain: true }).split("\n");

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
const projectAt = (name: string) => join(homedir(), "DEV", name);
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

function explained(line: string): Doc {
  const rule = DEFAULT_RULES.find(({ match }) => match.test(line));
  if (!rule) throw new Error(`no general rule reads ${line}`);
  const expected = estimate(NO_PAST, basisOf(rule, { given: null, ofWrapper: false }));
  return explainDoc(line, {
    rule,
    location: { repository: "/work/shop/.git", folder: "" },
    estimate: expected,
    lane: laneOf(expected.cost, capacity),
    keepsPass: rule.cached,
  });
}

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
  command: string;
  lines: string[];
}

/** The samples of a list of lines: what follows each `$ ` line, up to the next one. */
function samplesOf(lines: readonly string[]): Sample[] {
  const samples: Sample[] = [];
  for (const line of lines) {
    if (line.startsWith(PROMPT)) samples.push({ command: line.slice(PROMPT.length), lines: [] });
    else samples.at(-1)?.lines.push(line);
  }
  return samples.map(({ command, lines }) => ({
    command,
    lines: lines.slice(0, lines.findLastIndex((line) => line !== "") + 1),
  }));
}

/** The indented blocks of a page of Markdown: a blank line stays inside one, any other line ends it. */
function markdownSamples(text: string): Sample[] {
  const blocks: string[][] = [[]];
  for (const line of text.split("\n")) {
    if (line.startsWith(MARKDOWN_CODE)) blocks.at(-1)?.push(line.slice(MARKDOWN_CODE.length));
    else if (line === "") blocks.at(-1)?.push(line);
    else blocks.push([]);
  }
  return blocks.flatMap(samplesOf);
}

function blockSamples(block: Block): Sample[] {
  if (block.kind === "terminal") return samplesOf(block.lines);
  if (block.kind === "commands")
    return block.items.map(({ command, lines = [] }) => ({ command, lines }));
  return block.kind === "details" ? block.blocks.flatMap(blockSamples) : [];
}

/** The samples a page must hold, in the order it shows them, each with what the program draws. */
type Expected = [command: string, output: string[]][];

const GUIDE: Expected = [
  ["menisk status", drawn(statusDoc(idle, new Map()))],
  ["menisk status --live", drawn(threadsDoc(screen))],
  ["menisk status | cat", piped(statusDoc(busy, new Map())).split("\n")],
  ["menisk explain -- pnpm type-check", drawn(explained("pnpm type-check"))],
  ["menisk history", drawn(historyDoc(day, 1))],
  ["menisk tokens", drawn(tokensDoc(consumed, { days: TOKEN_DAYS, split: "session", top: TOP }))],
];
const SITE: Expected = [
  ["menisk status", drawn(statusDoc(idle, new Map()))],
  ["menisk status", drawn(statusDoc(busy, names))],
  ["menisk explain -- pnpm type-check", drawn(explained("pnpm type-check"))],
  ["menisk history --days 3", drawn(historyDoc(day, 3))],
  [
    "menisk tokens --by agent",
    drawn(tokensDoc(consumed, { days: TOKEN_DAYS, split: "agent", top: TOP })),
  ],
];

const PAGES: [page: string, expected: Expected, samples: Sample[]][] = [
  [
    "docs/usage.md",
    GUIDE,
    markdownSamples(readFileSync(join(import.meta.dir, "../docs/usage.md"), "utf8")),
  ],
  ...LANGUAGE_CODES.map((language): [string, Expected, Sample[]] => [
    `the usage page in ${language}`,
    SITE,
    docIn(language, "usage").sections.flatMap(({ blocks }) => blocks.flatMap(blockSamples)),
  ]),
];

describe("samples", () => {
  test.each(PAGES)("%s shows what the program prints", (_, expected, samples) => {
    const checked = samples.filter(
      ({ command, lines }) => CHECKED.test(command) && lines.length > 0,
    );
    expect(checked.map(({ command }) => command)).toEqual(expected.map(([command]) => command));
    for (const [at, { command, lines }] of checked.entries()) {
      const output = expected[at]?.[1] ?? [];
      if (lines.at(-1) !== CUT) expect(lines, command).toEqual(output);
      else {
        const shown = lines.slice(0, -1);
        expect(shown.length, `${command} shows nothing`).toBeGreaterThan(0);
        expect(output.length, `${command} is cut and nothing is left`).toBeGreaterThan(
          shown.length,
        );
        expect(shown, command).toEqual(output.slice(0, shown.length));
      }
    }
  });
});
