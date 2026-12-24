import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseJson } from "../../src/domain/json.ts";
import { homeEnv, SH } from "../children.ts";
import { onWindows } from "../platform.ts";
import { jsonAt, keysAt, stringAt } from "../support.ts";
import { MAIN } from "./machine.ts";

// menisk install on Windows comes with its installer: what it says and where it writes are proved there.

setDefaultTimeout(60_000);

/** A home where only Codex has ever run (or both agents), with the program in ~/.local/bin. */
let root: string;
let home: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-codex-"));
  home = join(root, "home");
  const program = join(home, ".local", "bin", "menisk");
  mkdirSync(dirname(program), { recursive: true });
  writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" --no-env-file "${MAIN}" "$@"\n`, {
    mode: 0o755,
  });
});
afterEach(() => rmSync(root, { recursive: true }));

async function run(program: string[], input = "", env: Record<string, string> = {}) {
  const child = Bun.spawn(program, {
    cwd: root,
    env: { ...homeEnv(home), PATH: "/usr/bin:/bin", ...env },
    stdin: new Blob([input]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [output, errors, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { output, errors, code };
}
const menisk = (command: string, env = {}) =>
  run([process.execPath, "--no-env-file", MAIN, command], "", env);

const codex = () => mkdirSync(join(home, ".codex"), { recursive: true });
const claude = () => mkdirSync(join(home, ".claude"), { recursive: true });
const hooksFile = () => join(home, ".codex", "hooks.json");
const read = () => parseJson(readFileSync(hooksFile(), "utf8"));

/** The fields the Codex documentation lists for a PreToolUse hook, with a shell command. */
const codexCall = (command: string, tool = "Bash") =>
  JSON.stringify({
    session_id: "s1",
    transcript_path: null,
    cwd: root,
    hook_event_name: "PreToolUse",
    model: "gpt",
    turn_id: "t1",
    permission_mode: "default",
    tool_name: tool,
    tool_use_id: "u1",
    tool_input: { command },
  });

describe.skipIf(onWindows)("menisk install, with Codex", () => {
  test("sets up Codex alone in its own file, says to trust the hook, and creates nothing for Claude Code", async () => {
    codex();
    writeFileSync(hooksFile(), '{\n  "description": "mine",\n  "hooks": {}\n}\n');
    const { output, errors, code } = await menisk("install");
    expect([errors, code]).toEqual(["", 0]);
    const lines = output.trim().split("\n");
    expect(lines[0]).toBe("Added the Menisk hook to 1 coding agent.");
    expect(lines[1]).toBe("Codex: ~/.codex/hooks.json");
    expect(lines[2]).toStartWith("  copy kept as ~/.codex/hooks.json.menisk-");
    expect(lines[3]).toBe("  Codex runs it once you trust it: open /hooks in Codex.");
    expect(keysAt(read())).toEqual(["description", "hooks"]);
    expect(jsonAt(read(), "hooks", "PreToolUse", 0, "matcher")).toBe("Bash");
    expect(readdirSync(home)).not.toContain(".claude");
  });

  test("run twice it changes nothing and no longer asks to trust", async () => {
    codex();
    await menisk("install");
    const before = readFileSync(hooksFile(), "utf8");
    const { output } = await menisk("install");
    expect(output).toStartWith(
      "The Menisk hook was already in 1 coding agent.\nCodex: ~/.codex/hooks.json\n  already there\n",
    );
    expect(output).not.toContain("trust");
    expect(readFileSync(hooksFile(), "utf8")).toBe(before);
  });

  test("both agents: one line for each", async () => {
    codex();
    claude();
    const { output } = await menisk("install");
    const lines = output.trim().split("\n");
    expect(lines[0]).toBe("Added the Menisk hook to 2 coding agents.");
    expect(lines[1]).toBe("Claude Code: ~/.claude/settings.json");
    expect(lines).toContain("Codex: ~/.codex/hooks.json");
  });

  test("CODEX_HOME says where Codex keeps its hooks", async () => {
    const elsewhere = join(root, "elsewhere");
    mkdirSync(elsewhere);
    const { output } = await menisk("install", { CODEX_HOME: elsewhere });
    expect(output).toContain("hooks.json");
    expect(readdirSync(elsewhere)).toEqual(["hooks.json"]);
    expect(readdirSync(home)).not.toContain(".codex");
  });

  test("a hooks.json that is not JSON is left as it is, with the line to add by hand", async () => {
    codex();
    writeFileSync(hooksFile(), "{ nope");
    const { output } = await menisk("install");
    expect(output).toStartWith("Left 1 coding agent as it is.\nCodex: ~/.codex/hooks.json\n");
    expect(output).toContain("  Left as it is, because it is not valid JSON.");
    expect(readFileSync(hooksFile(), "utf8")).toBe("{ nope");
  });

  test("neither agent: one line says so", async () => {
    const { output } = await menisk("install");
    expect(output).toStartWith("No coding agent was found, so no hook was added.");
  });
});

describe.skipIf(onWindows)("menisk uninstall, with Codex", () => {
  test("takes back its own hook from each agent, and no other", async () => {
    codex();
    claude();
    const theirs = { type: "command", command: "audit-it" };
    writeFileSync(
      hooksFile(),
      JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [theirs] }] } }),
    );
    await menisk("install");
    const { output } = await menisk("uninstall");
    expect(output).toStartWith("Removed the Menisk hook from 2 coding agents.");
    expect(output).toContain("Codex: ~/.codex/hooks.json");
    expect(output).toContain("Claude Code: ~/.claude/settings.json");
    expect(read()).toEqual({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [theirs] }] } });
  });

  test("neither agent: nothing to take back", async () => {
    expect((await menisk("uninstall")).output).toStartWith("No coding agent was found");
  });
});

describe.skipIf(onWindows)(
  "the hook line of Codex, run as Codex runs it, from a home where nothing has run",
  () => {
    const line = async () => {
      codex();
      await menisk("install");
      return stringAt(read(), "hooks", "PreToolUse", 0, "hooks", 0, "command");
    };

    test("refuses a heavy command with a reason the agent reads", async () => {
      const { output, errors, code } = await run(
        [SH, "-c", await line()],
        codexCall("pnpm type-check"),
      );
      expect([errors, code]).toEqual(["", 0]);
      const decision = jsonAt(parseJson(output), "hookSpecificOutput");
      expect(jsonAt(decision, "hookEventName")).toBe("PreToolUse");
      expect(jsonAt(decision, "permissionDecision")).toBe("deny");
      expect(stringAt(decision, "permissionDecisionReason")).toContain("run --");
    });

    test("says nothing of a light command, and nothing of a patch whose text looks like a heavy one", async () => {
      const shell = await line();
      for (const call of [codexCall("ls"), codexCall("pnpm type-check", "apply_patch")]) {
        expect(await run([SH, "-c", shell], call)).toEqual({
          output: "",
          errors: "",
          code: 0,
        });
      }
    });
  },
);
