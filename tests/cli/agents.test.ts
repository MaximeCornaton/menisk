import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { AGENTS } from "../../src/adapters/agents/index.ts";
import { MAIN } from "./machine.ts";

setDefaultTimeout(60_000);

// biome-ignore lint/suspicious/noExplicitAny: the JSON of an agent, read by key below
type Json = any;

/**
 * The agents added after Claude Code and Codex, one description each: what its documentation says it
 * sends before a shell command and before another tool, and what it reads back. Nothing here was run
 * inside the real agent (none is installed); the payloads are the documented fields.
 */
interface Documented {
  name: string;
  /** Folder and file, from the home. */
  folder: string;
  file: string;
  /** The documented question for a shell command, and for another tool. */
  shell: (cwd: string, command: string) => unknown;
  other?: (cwd: string) => unknown;
  /** The line of our hook, read from the file the agent reads. */
  lineIn: (file: Json) => string;
  /** What the file holds once installed on an empty file. */
  installed: (line: string) => unknown;
  /** The reason the agent gives the model, read from the answer. */
  reasonOf: (answer: Json) => string;
  /** The exit code of the line when Menisk itself fails. */
  failure: number;
}

const DOCUMENTED: Documented[] = [
  {
    name: "Gemini CLI",
    folder: ".gemini",
    file: "settings.json",
    shell: (cwd, command) => ({
      session_id: "s1",
      transcript_path: "/tmp/t.json",
      cwd,
      hook_event_name: "BeforeTool",
      timestamp: "2026-01-01T00:00:00Z",
      tool_name: "run_shell_command",
      tool_input: { command },
    }),
    other: (cwd) => ({
      session_id: "s1",
      transcript_path: "/tmp/t.json",
      cwd,
      hook_event_name: "BeforeTool",
      timestamp: "2026-01-01T00:00:00Z",
      tool_name: "write_file",
      tool_input: { command: "pnpm type-check", file_path: "a.txt" },
    }),
    lineIn: (file) => file.hooks.BeforeTool[0].hooks[0].command,
    installed: (line) => ({
      hooks: {
        BeforeTool: [
          {
            matcher: "run_shell_command",
            hooks: [{ type: "command", command: line, timeout: 2000 }],
          },
        ],
      },
    }),
    reasonOf: (answer) => {
      expect(answer.decision).toBe("deny");
      return answer.reason;
    },
    failure: 1,
  },
  {
    name: "Cursor",
    folder: ".cursor",
    file: "hooks.json",
    shell: (cwd, command) => ({ command, cwd, sandbox: false }),
    // Cursor sends other tools to other events, never to this one.
    lineIn: (file) => file.hooks.beforeShellExecution[0].command,
    installed: (line) => ({
      version: 1,
      hooks: { beforeShellExecution: [{ command: line, timeout: 2 }] },
    }),
    reasonOf: (answer) => {
      expect(answer.permission).toBe("deny");
      expect(answer.user_message).toBe(answer.agent_message);
      return answer.agent_message;
    },
    failure: 1,
  },
  {
    name: "GitHub Copilot CLI",
    folder: ".copilot",
    file: join("hooks", "menisk.json"),
    shell: (cwd, command) => ({
      sessionId: "s1",
      timestamp: 1_700_000_000_000,
      cwd,
      toolName: "bash",
      toolArgs: JSON.stringify({ command }),
    }),
    other: (cwd) => ({
      sessionId: "s1",
      timestamp: 1_700_000_000_000,
      cwd,
      toolName: "edit",
      toolArgs: { command: "pnpm type-check", path: "a.txt" },
    }),
    lineIn: (file) => file.hooks.preToolUse[0].bash,
    installed: (line) => ({
      version: 1,
      hooks: { preToolUse: [{ type: "command", bash: line, timeoutSec: 2 }] },
    }),
    reasonOf: (answer) => {
      expect(answer.permissionDecision).toBe("deny");
      return answer.permissionDecisionReason;
    },
    // A command hook that fails, with any code, refuses the tool: Menisk's failure must be 0.
    failure: 0,
  },
];

let root: string;
let home: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-agents-"));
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
    env: { HOME: home, PATH: "/usr/bin:/bin", ...env },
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

describe.each(DOCUMENTED)("$name", (agent) => {
  const folder = () => mkdirSync(join(home, agent.folder), { recursive: true });
  const path = () => join(home, agent.folder, agent.file);
  const read = () => JSON.parse(readFileSync(path(), "utf8"));
  const installed = async () => {
    folder();
    await menisk("install");
    return read();
  };

  test("install writes the shape its documentation gives, in a file that did not exist", async () => {
    folder();
    const { output, errors, code } = await menisk("install");
    expect([errors, code]).toEqual(["", 0]);
    expect(output.split("\n")[0]).toStartWith(
      `Added the Menisk hook to ~/${agent.folder}/${agent.file.replace("\\", "/")}`,
    );
    const file = read();
    expect(file).toEqual(agent.installed(agent.lineIn(file)));
    expect(agent.lineIn(file)).toEndWith(` hook || exit ${agent.failure}`);
    expect(agent.lineIn(file)).toStartWith('"$HOME/.local/bin/menisk"');
    // Run twice, nothing changes.
    const before = readFileSync(path(), "utf8");
    expect((await menisk("install")).output).toContain("is already in");
    expect(readFileSync(path(), "utf8")).toBe(before);
  });

  test("a home without this agent gets nothing of it", async () => {
    await menisk("install");
    expect(readdirSync(home)).toEqual([".local"]);
  });

  test("uninstall takes back its hook and nothing of the person's", async () => {
    folder();
    await menisk("install");
    const { output } = await menisk("uninstall");
    expect(output.split("\n")[0]).toStartWith("Removed the Menisk hook from ~/");
    expect(read()).toEqual({});
  });

  test("a file that is not JSON is left as it is, with what to add by hand", async () => {
    folder();
    mkdirSync(dirname(path()), { recursive: true });
    writeFileSync(path(), "{ nope");
    const { output } = await menisk("install");
    expect(output.split("\n")[0]).toContain("as it is, because it is not valid JSON.");
    expect(output.split("\n")[0]).toContain(
      `${agent.lineIn(agent.installed('X"'))}`.length > 0 ? "hooks" : "",
    );
    expect(readFileSync(path(), "utf8")).toBe("{ nope");
  });

  describe("its hook line, run as the agent runs it, from a home where nothing has run", () => {
    test("refuses a heavy command, in the words of the agent, with a reason the model reads", async () => {
      const line = agent.lineIn(await installed());
      const { output, errors, code } = await run(
        ["/bin/sh", "-c", line],
        JSON.stringify(agent.shell(root, "pnpm type-check")),
      );
      expect([errors, code]).toEqual(["", 0]);
      expect(agent.reasonOf(JSON.parse(output))).toContain("run --");
    });

    test("says nothing of a light command, nor of another tool whose text looks heavy", async () => {
      const line = agent.lineIn(await installed());
      for (const call of [agent.shell(root, "ls"), ...(agent.other ? [agent.other(root)] : [])]) {
        expect(await run(["/bin/sh", "-c", line], JSON.stringify(call))).toEqual({
          output: "",
          errors: "",
          code: 0,
        });
      }
    });

    test(`when Menisk itself fails the line exits ${agent.failure}`, async () => {
      const line = agent.lineIn(await installed());
      const { output, code } = await run(["/bin/sh", "-c", line], "not json");
      expect([output, code]).toEqual(["", agent.failure]);
    });

    test("a missing program is a failure of the same kind", async () => {
      const line = agent.lineIn(await installed());
      rmSync(join(home, ".local"), { recursive: true });
      const { code } = await run(["/bin/sh", "-c", line], JSON.stringify(agent.shell(root, "ls")));
      expect(code).toBe(agent.failure);
    });
  });
});

describe("the agents recognise what they are sent, never a flag", () => {
  const payloads = DOCUMENTED.map((agent) => ({
    name: agent.name,
    call: agent.shell(root ?? "/", "ls"),
  }));
  const claude = {
    cwd: "/",
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_input: { command: "ls" },
  };

  test("each payload is read by its agent and by no other (Claude Code and Codex share theirs)", () => {
    for (const { name, call } of [...payloads, { name: "Claude Code", call: claude }]) {
      const readers = AGENTS.filter((agent) => agent.ask(call)).map((agent) => agent.name);
      expect(readers).toEqual(name === "Claude Code" ? ["Claude Code", "Codex"] : [name]);
    }
  });

  test("garbage is read by none", () => {
    for (const call of [null, 3, "x", [], {}, { command: 3 }, { tool_input: "ls" }]) {
      expect(AGENTS.filter((agent) => agent.ask(call))).toEqual([]);
    }
  });
});

describe("a third agent is a file of agents/ and a line of its index", () => {
  test("a made-up agent installs, answers and uninstalls with no other change", async () => {
    const { flatShape } = await import("../../src/domain/hook-file.ts");
    const { install } = await import("../../src/cli/install.ts");
    const { uninstall } = await import("../../src/cli/uninstall.ts");
    const folder = join(root, "made-up");
    mkdirSync(folder);
    const fake = {
      name: "Made-up",
      folder: () => folder,
      file: "rules.json",
      shape: flatShape({ event: "before", field: "run", failure: "deny-on-failure", extra: {} }),
      processes: /\/made-up$/,
      ask: () => undefined,
      answer: (reason: string) => ({ no: reason }),
    };
    expect(install([], [fake])).toContain(`Added the Menisk hook to ${folder}/rules.json`);
    const file = JSON.parse(readFileSync(join(folder, "rules.json"), "utf8"));
    expect(file.hooks.before[0].run).toEndWith("hook || exit 0");
    expect(uninstall([], [fake])).toContain("Removed the Menisk hook");
    expect(JSON.parse(readFileSync(join(folder, "rules.json"), "utf8"))).toEqual({});
  });
});
