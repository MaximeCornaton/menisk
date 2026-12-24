import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { parseJson } from "../../src/domain/json.ts";
import { holdLock } from "../adapters/holder.ts";
import { homeEnv } from "../children.ts";
import { READ_REFUSED, unreadable } from "../denied.ts";
import { jsonAt } from "../support.ts";
import { MAIN } from "./machine.ts";

setDefaultTimeout(60_000);

/**
 * `menisk tokens` in a home of its own under `root`, which also holds the transcripts it reads (`elsewhere`): none of
 * the machine the tests run on.
 */
async function tokens(root: string, ...args: string[]) {
  const child = Bun.spawn([process.execPath, "--no-env-file", MAIN, "tokens", ...args], {
    env: {
      ...homeEnv(join(root, "home")),
      PATH: "/usr/bin:/bin",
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
    const restore = unreadable(transcript, "file");
    const { code, errors } = await tokens(root).finally(restore);
    expect([code, errors]).toEqual([
      EXIT_CODES.forThePerson,
      `menisk: ${transcript} cannot be read (${READ_REFUSED})\n`,
    ]);
  }));

test("a folder of transcripts that cannot be read is named by its own path", () =>
  inNewRoot(async (root) => {
    if (process.getuid?.() === 0) return;
    const sealed = join(root, "elsewhere", "projects", "p", "sealed");
    mkdirSync(sealed, { recursive: true });
    const restore = unreadable(sealed, "folder");
    const { code, errors } = await tokens(root).finally(restore);
    expect([code, errors]).toEqual([
      EXIT_CODES.forThePerson,
      `menisk: ${sealed} cannot be read (${READ_REFUSED})\n`,
    ]);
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
