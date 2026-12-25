import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SYSTEM_PATH } from "../../src/adapters/start-program.ts";
import type { TokenReport } from "../../src/app/token-report.ts";
import { tokensDoc } from "../../src/cli/tokens.ts";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { parseJson } from "../../src/domain/json.ts";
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

test("a transcript that cannot be read is named, in one line, and the index is not blamed", () =>
  inNewRoot(async (root) => {
    if (process.getuid?.() === 0) return;
    const project = join(root, "elsewhere", "projects", "p");
    mkdirSync(project, { recursive: true });
    const transcript = join(project, "s1.jsonl");
    writeFileSync(transcript, "{}\n");
    chmodSync(transcript, 0o000);
    const { code, errors } = await tokens(root);
    expect([code, errors]).toEqual([
      EXIT_CODES.forThePerson,
      `menisk: ${transcript} cannot be read (EACCES)\n`,
    ]);
  }));

test("a folder of transcripts that cannot be read is named by its own path", () =>
  inNewRoot(async (root) => {
    if (process.getuid?.() === 0) return;
    const sealed = join(root, "elsewhere", "projects", "p", "sealed");
    mkdirSync(sealed, { recursive: true });
    chmodSync(sealed, 0o000);
    try {
      const { code, errors } = await tokens(root);
      expect([code, errors]).toEqual([
        EXIT_CODES.forThePerson,
        `menisk: ${sealed} cannot be read (EACCES)\n`,
      ]);
    } finally {
      chmodSync(sealed, 0o700);
    }
  }));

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
  const doc = tokensDoc({ total: unknown, groups }, { days: 7, split: "session", top: 10 });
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
