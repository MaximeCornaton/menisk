import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { codeBlocks } from "../site/kit/build/markdown.ts";
import { MORE } from "../site/shown.ts";
import { parseRules } from "../src/adapters/rules-format.ts";
import type { QueueStatus } from "../src/app/queue-status.ts";
import type { TokenReport } from "../src/app/token-report.ts";
import { explainReport } from "../src/cli/explain.ts";
import { HISTORY_DEFAULTS, historyDoc } from "../src/cli/history.ts";
import { hookedLine } from "../src/cli/hooked-line.ts";
import { chosenDoc } from "../src/cli/mode.ts";
import { statusPages } from "../src/cli/status.ts";
import { stuckNotice } from "../src/cli/stuck-notice.ts";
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
 * The guide (docs/usage.md) is held sample by sample, in order: its translation has the same code, or the build of the
 * site refuses it. A sample is what follows a `$ ` line in a block of code, or a block without one. Each is listed with
 * what holds it: the lines the program gives from one invented machine (all of them, or their beginning followed by
 * `MORE`, which never stands for a notice), a command to type with nothing below it, the rules example that the
 * program reads, or a file of another program's permission rules, which `docs.test.ts` holds. Code in running text,
 * tables and labels is not held here.
 *
 * The machine is not the one of `cli/fixtures.ts`, which is loaded on purpose (short of memory, long lines, a
 * priority) to try the renderers: a reader of the guide is shown a quiet one.
 */

/** The width of the terminal the samples are drawn for. */
const SAMPLE_COLUMNS = 100;
const PROMPT = "$ ";
/** The home of a person who wrote no rule: nothing lies there. */
const HOME = join(import.meta.dir, "no-such-home");
const RULES_FILE = join(HOME, ".menisk", "rules.json");

const drawn = (doc: Doc): string[] =>
  atTerminal(doc, { columns: SAMPLE_COLUMNS, plain: true, home: HOME }).split("\n");

const capacity = capacityOf({ memory: 16, cores: 10 }, "balanced");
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

/** A person with no rule of an agent. */
const NO_RULES = { folders: ["~/web"], speakOf: () => undefined, unread: () => [] };

const explain = async (command: string[], file: string) =>
  drawn(
    (
      await explainReport(command, {
        path: join(import.meta.dir, ".."),
        pastOf: () => NO_PAST,
        limits: capacity,
        digest: FAKE_DIGEST,
        person: NO_RULES,
        inside: () => false,
        file,
      })
    ).doc,
  );
const explanation = await explain(["pnpm", "type-check"], RULES_FILE);
const pages = await statusPages(undefined, RULES_FILE);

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

const markdownSamples = (text: string): Sample[] =>
  codeBlocks(text).flatMap((block) => samplesOf(block.split("\n")));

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
/** A command to type: nothing stands below it. That `menisk` has it is held by `docs.test.ts`, for every page. */
const typed: Check = ({ shown, lines }) => expect([[], [shown]], shown).toContainEqual(lines);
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
const stuck = drawn([
  stuckNotice({
    programs: 104,
    used: 36.7,
    usedComplete: true,
    apps: ["Visual Studio Code"],
  }),
]);
/** The lines a person must read, whatever else a sample leaves out. */
const notices = [...drawn(pages.rules ? [pages.rules] : []), ...newer];
/** The reader of the guide has one agent. */
const hooked = { hooks: hookedLine([{ name: "Claude Code", hook: "on" }], true) };
const idleStatus = drawn(pages.printed(idle, new Map(), hooked));

const INSTALL_LINE =
  "curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh";

/** The files of permission rules, one for each agent that has them. */
const PERMISSIONS: Expected = [
  ['"permissions": {', permissions],
  [
    'prefix_rule(pattern = ["menisk", "run", "--", "npm", "test"], decision = "allow")',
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
  ["menisk status", printed(drawn(pages.printed(busy, names, hooked)))],
  ["menisk mode full", printed(drawn(chosenDoc("full", 13)))],
  ["menisk explain -- pnpm type-check", printed(explanation)],
  ["menisk history", printed(drawn(historyDoc(day, HISTORY_DEFAULTS.days)))],
  ["menisk tokens", printed(drawn(tokensDoc(consumed, TOKENS_DEFAULTS)))],
  ["menisk status --live", printed(drawn(pages.live(screen)))],
  [
    "menisk status | cat",
    printed(piped(pages.printed(busy, new Map(), hooked), { home: HOME }).split("\n")),
  ],
  [stuck[0] ?? "", printed(stuck)],
  ["Advice", printed(advice)],
  ["{", rulesExample],
  ["{", rulesExample],
  ["menisk update", printed(updating)],
  [newer.join("\n"), printed(newer)],
  ...UNINSTALL,
];
/** What `menisk explain` answers to the example of `rules.json`: the command, then each line the guide quotes. */
const EXAMPLE_ANSWER = /`menisk explain -- (pnpm e2e)` answers (.*)/;

describe("samples", () => {
  const guide = readFileSync(join(import.meta.dir, "../docs/usage.md"), "utf8");

  test("a block of code is read in whatever way it is written", () => {
    const written = [
      "```\n$ a\n```",
      "    $ b",
      "> ```sh\n> $ c\n> ```",
      "- said\n\n  ```sh\n  $ d\n  ```",
    ];
    expect(markdownSamples(written.join("\n\n")).map(({ shown }) => shown)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  test("docs/usage.md says what `menisk explain` answers to its example of rules.json", async () => {
    const [, command = "", answer = ""] = guide.match(EXAMPLE_ANSWER) ?? [];
    const quoted = [...answer.matchAll(/`([^`]+)`/g)].map(([, line = ""]) => line);
    const example = codeBlocks(guide).find((block) => block.startsWith("{\n")) ?? "";
    const folder = mkdtempSync(join(tmpdir(), "menisk-samples-"));
    try {
      const file = join(folder, "rules.json");
      writeFileSync(file, example);
      const lines = await explain(command.split(" "), file);
      const shown = lines.map((line) => line.trim().replaceAll(/\s+/g, " "));
      expect(quoted).not.toEqual([]);
      for (const line of quoted)
        expect(
          shown.some((one) => one === line || one.startsWith(`${line},`)),
          `explain has no line ${line}`,
        ).toBe(true);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  test("docs/usage.md shows what the program prints", () => {
    const samples = markdownSamples(guide);
    expect(samples.map(({ shown }) => shown)).toEqual(GUIDE.map(([shown]) => shown));
    for (const [at, sample] of samples.entries()) GUIDE[at]?.[1](sample);
  });
});
