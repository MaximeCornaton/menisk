import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SYSTEM_PATH } from "../../src/adapters/start-program.ts";
import type { AdvisedCache, TokenReport } from "../../src/app/token-report.ts";
import { tokensDoc } from "../../src/cli/tokens.ts";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { parseJson } from "../../src/domain/json.ts";
import { MINUTE } from "../../src/domain/units.ts";
import type { Usage } from "../../src/domain/usage.ts";
import { holdLock } from "../adapters/holder.ts";
import { jsonAt } from "../support.ts";
import { atTerminal } from "../terminal.ts";
import { MAIN } from "./machine.ts";

/**
 * `menisk tokens` in a home of its own under `root`, which also holds the transcripts it reads (`elsewhere`): none of
 * the machine the tests run on.
 */
async function tokens(root: string, ...args: string[]) {
  const child = Bun.spawn([process.execPath, "--no-env-file", MAIN, "tokens", ...args], {
    env: {
      HOME: join(root, "home"),
      PATH: SYSTEM_PATH,
      CLAUDE_CONFIG_DIR: join(root, "elsewhere"),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [output, errors, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, output, errors };
}

/** Runs `use` on a new `root` with an empty home of Menisk, and removes it. */
async function inNewRoot(use: (root: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "menisk-tokens-"));
  try {
    mkdirSync(join(root, "home", ".menisk"), { recursive: true });
    await use(root);
  } finally {
    rmSync(root, { recursive: true });
  }
}

test("the transcripts are read where CLAUDE_CONFIG_DIR says, not in ~/.claude", () =>
  inNewRoot(async (root) => {
    const project = join(root, "elsewhere", "projects", "p");
    mkdirSync(project, { recursive: true });
    const call = {
      type: "assistant",
      timestamp: new Date().toISOString(),
      message: {
        id: "m1",
        model: "claude-opus-5-5",
        usage: { input_tokens: 1, output_tokens: 10, speed: "standard" },
      },
    };
    writeFileSync(join(project, "s1.jsonl"), `${JSON.stringify(call)}\n`);
    const { output } = await tokens(root, "--json");
    expect(jsonAt(parseJson(output), "total", "calls")).toBe(1);
  }));

test("a held index is told in one sentence, with the exit code of a message for the person", () =>
  inNewRoot(async (root) => {
    expect((await tokens(root)).code).toBe(EXIT_CODES.passed);
    const holder = await holdLock(join(root, "home", ".menisk", "usage.db"));
    try {
      const { code, errors } = await tokens(root);
      expect([code, errors]).toEqual([
        EXIT_CODES.forThePerson,
        "menisk: the index of token usage is busy, try again in a moment\n",
      ]);
    } finally {
      await holder.release();
    }
  }));

/** One call of now, on the line of a transcript. */
const callNow = `${JSON.stringify({
  type: "assistant",
  timestamp: new Date().toISOString(),
  message: { id: "m1", model: "claude-opus-5-5", usage: { input_tokens: 1, output_tokens: 1 } },
})}\n`;

test.each<[string, (project: string) => string]>([
  [
    "a transcript",
    (project) => {
      const transcript = join(project, "a.jsonl");
      writeFileSync(transcript, "{}\n", { mode: 0 });
      return transcript;
    },
  ],
  [
    "a folder of transcripts",
    (project) => {
      const sealed = join(project, "sealed");
      mkdirSync(sealed, { mode: 0 });
      return sealed;
    },
  ],
])("%s that cannot be read is named in a warning, and the rest is counted", (_, seal) =>
  inNewRoot(async (root) => {
    if (process.getuid?.() === 0) return;
    const project = join(root, "elsewhere", "projects", "p");
    mkdirSync(project, { recursive: true });
    const sealed = seal(project);
    writeFileSync(join(project, "s1.jsonl"), callNow);
    try {
      const { code, output } = await tokens(root);
      expect(code).toBe(EXIT_CODES.passed);
      expect(output).toContain(`${sealed} cannot be read (EACCES).`);
      const json = parseJson((await tokens(root, "--json")).output);
      expect(jsonAt(json, "total", "calls")).toBe(1);
      expect(jsonAt(json, "unread")).toEqual([`${sealed} cannot be read (EACCES)`]);
    } finally {
      chmodSync(sealed, 0o700);
    }
  }),
);

test.skipIf(process.getuid?.() === 0)("a sealed folder of Claude Code is not an empty one", () =>
  inNewRoot(async (root) => {
    const folder = join(root, "elsewhere");
    mkdirSync(join(folder, "projects"), { recursive: true });
    chmodSync(folder, 0);
    try {
      const { code, output } = await tokens(root);
      expect(code).toBe(EXIT_CODES.passed);
      expect(output).toContain(`${join(folder, "projects")} cannot be read (EACCES).`);
    } finally {
      chmodSync(folder, 0o700);
    }
  }),
);

test("a folder of transcripts that is a link is read as one", () =>
  inNewRoot(async (root) => {
    const projects = join(root, "elsewhere", "projects");
    mkdirSync(projects, { recursive: true });
    mkdirSync(join(root, "moved"));
    const call = {
      type: "assistant",
      timestamp: new Date().toISOString(),
      message: { id: "m1", model: "claude-opus-5-5", usage: { input_tokens: 1, output_tokens: 1 } },
    };
    writeFileSync(join(root, "moved", "s1.jsonl"), `${JSON.stringify(call)}\n`);
    symlinkSync(join(root, "moved"), join(projects, "p"));
    const { output } = await tokens(root, "--json");
    expect(jsonAt(parseJson(output), "total", "calls")).toBe(1);
  }));

/** A week whose only model has no price of its own, told by both renderers and by `--json`. */
const ESTIMATED = {
  calls: 2,
  cost: { input: 1, cacheRead: 1, cacheWrite: 1, output: 1 },
  context: 1000,
  rebuilt: { expired: 2, changed: 0 },
  pricedAs: { "claude-opus-999": "claude-opus-9" },
  rebuiltEstimated: { expired: true, changed: false },
  unpriced: 0,
  unpricedModels: [],
};

test("a person reads each estimated amount marked, what the mark means and whose price was taken", () => {
  const report: TokenReport = {
    total: ESTIMATED,
    groups: [{ key: "s1", label: "one", usage: ESTIMATED }],
    oneHourCache: undefined,
  };
  const shown = atTerminal(tokensDoc(report, { days: 7, split: "session", top: 10 }), {
    plain: true,
  });
  expect(shown).toContain("~$4.00 at API prices");
  expect(shown).toContain("~$2.00: ~$2.00 after an expired cache, $0.00 after a changed context");
  expect(shown).toMatch(/~\$4\.00 +2 +1k +~\$2\.00 +one/);
  expect(shown).toContain("claude-opus-999 at the price of claude-opus-9.");
  expect(shown).toContain("~ before an amount");
});

test("a model without a price is named, a few of them, and its amounts never read as free", () => {
  const unknown: Usage = {
    ...ESTIMATED,
    cost: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 },
    rebuilt: { expired: 0, changed: 0 },
    pricedAs: {},
    rebuiltEstimated: { expired: false, changed: false },
    unpriced: 2,
    unpricedModels: ["m-e", "m-b", "m-a", "m-d", "m-c"],
  };
  const groups = [{ key: "s1", label: "one", usage: unknown }];
  const doc = tokensDoc(
    { total: unknown, groups, oneHourCache: undefined },
    { days: 7, split: "session", top: 10 },
  );
  const shown = atTerminal(doc, { plain: true });
  expect(shown).toContain("not in these amounts: m-a, m-b, m-c and 2 more.");
  expect(shown).toMatch(/- +2 +1k +- +one/);
  expect(shown).not.toContain("$0.00");
});

test("an agent reads the mark in a pipe, and a script in --json", () =>
  inNewRoot(async (root) => {
    const project = join(root, "elsewhere", "projects", "p");
    mkdirSync(project, { recursive: true });
    const call = {
      type: "assistant",
      timestamp: new Date().toISOString(),
      message: {
        id: "m1",
        model: "claude-opus-999",
        usage: { input_tokens: 1_000_000, output_tokens: 1 },
      },
    };
    writeFileSync(join(project, "s1.jsonl"), `${JSON.stringify(call)}\n`);
    const { output } = await tokens(root);
    expect(output).toMatch(/^~\$\d+\.\d\d at API prices/);
    expect(output).toContain("claude-opus-999 at the price of claude-opus-");
    expect(output).not.toContain("have no known price");
    const json = parseJson((await tokens(root, "--json")).output);
    expect(jsonAt(json, "total", "pricedAs", "claude-opus-999")).toStartWith("claude-opus-");
  }));

/** The transcript of an agent of the type `builder` that paid a million tokens again after a pause of 6 minutes. */
function writePausedAgent(root: string): void {
  const agents = join(root, "elsewhere", "projects", "p", "s1", "subagents");
  mkdirSync(agents, { recursive: true });
  const call = (id: string, ago: number) => ({
    type: "assistant",
    timestamp: new Date(Date.now() - ago).toISOString(),
    message: {
      id,
      model: "claude-opus-5-5",
      usage: { cache_creation_input_tokens: 1_000_000, output_tokens: 1 },
    },
  });
  const calls = [call("m1", 7 * MINUTE), call("m2", MINUTE)];
  writeFileSync(
    join(agents, "agent-a1.jsonl"),
    calls.map((c) => `${JSON.stringify(c)}\n`).join(""),
  );
  writeFileSync(join(agents, "agent-a1.meta.json"), JSON.stringify({ agentType: "builder" }));
}

const WOULD_HAVE_COST = "would have cost $1.80 less (18%) at API prices in the last 7 days";

test("the advice is read in a pipe, whatever the split, and by a script in --json", () =>
  inNewRoot(async (root) => {
    writePausedAgent(root);
    for (const split of ["type", "model"]) {
      const { output } = await tokens(root, "--by", split);
      expect(output).toContain(
        `1h cache: builder ${WOULD_HAVE_COST}, with cacheTtl: 1h under experimental in the file of its definition.`,
      );
      expect(output).toContain("(https://code.claude.com/docs/en/sub-agents)");
    }
    const json = parseJson((await tokens(root, "--json")).output);
    expect(jsonAt(json, "oneHourCache")).toEqual([
      {
        type: "builder",
        kind: "subagent",
        paid: expect.closeTo(10),
        saving: expect.closeTo(1.8),
        estimated: false,
      },
    ]);
  }));

test("fewer days than the advice is judged on say so, and not that there is none", () =>
  inNewRoot(async (root) => {
    writePausedAgent(root);
    const { output } = await tokens(root, "--days", "1");
    expect(output).toContain("$10.00 at API prices in the last 1 days.");
    expect(output).toContain("A cache of one hour is judged on 7 days or more.");
    expect(output).not.toMatch(/advi[cs]e/i);
    const json = (await tokens(root, "--days", "1", "--json")).output;
    expect(json).toContain('"groups"');
    expect(json).not.toContain("oneHourCache");
  }));

const adviceShown = (oneHourCache: TokenReport["oneHourCache"], days = 7) =>
  atTerminal(
    tokensDoc({ total: ESTIMATED, groups: [], oneHourCache }, { days, split: "session", top: 10 }),
    { plain: true },
  );

test("main conversations are sent to their setting, and hear nothing of definitions", () => {
  const main: AdvisedCache = {
    type: "main session",
    kind: "session",
    paid: 10,
    saving: 2,
    estimated: true,
  };
  const shown = adviceShown([main], 30);
  expect(shown).toContain("main session would have cost ~$2.00 less (20%)");
  expect(shown).toContain("in the last 30 days, with");
  expect(shown).toContain('"promptCacheTtl": "1h" in the settings of Claude Code.');
  expect(shown).not.toContain("definition");
  expect(adviceShown([main, { ...main, type: "builder", kind: "subagent" }])).toContain(
    "A built-in type has no file",
  );
});

test("days with nothing to advise say so in one line", () => {
  expect(adviceShown([])).toContain("No cache of one hour to advise on these days.");
  expect(adviceShown([])).not.toContain("1h cache");
});
