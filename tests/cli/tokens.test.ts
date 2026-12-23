import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseJson } from "../../src/domain/json.ts";
import { jsonAt } from "../support.ts";
import { MAIN } from "./machine.ts";

setDefaultTimeout(60_000);

test("the transcripts are read where CLAUDE_CONFIG_DIR says, not in ~/.claude", async () => {
  const root = mkdtempSync(join(tmpdir(), "menisk-tokens-"));
  try {
    const project = join(root, "elsewhere", "projects", "p");
    mkdirSync(project, { recursive: true });
    mkdirSync(join(root, "home", ".menisk"), { recursive: true });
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
    const child = Bun.spawn([process.execPath, "--no-env-file", MAIN, "tokens", "--json"], {
      env: {
        HOME: join(root, "home"),
        PATH: "/usr/bin:/bin",
        CLAUDE_CONFIG_DIR: join(root, "elsewhere"),
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = await new Response(child.stdout).text();
    await child.exited;
    expect(jsonAt(parseJson(output), "total", "calls")).toBe(1);
  } finally {
    rmSync(root, { recursive: true });
  }
});
