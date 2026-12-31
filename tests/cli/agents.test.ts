import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";

import { dirname, join } from "node:path";
import { AGENTS, askedBy } from "../../src/adapters/agents/index.ts";
import { hookByHand } from "../../src/cli/hook-words.ts";
import { parseJson } from "../../src/domain/json.ts";
import { jsonAt, stringAt } from "../support.ts";
import { piped } from "../terminal.ts";
import { Stranger } from "./stranger.ts";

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
  other: (cwd: string) => unknown;
  /** The line of our hook, read from the file the agent reads. */
  lineIn: (file: unknown) => string;
  /** What the file holds once installed on an empty file. */
  installed: (line: string) => Record<string, unknown>;
  /** A file of the person's that turns every hook off, and the setting the message names. */
  off: { file: unknown; setting: string };
  /** What install says of its permission rules, at its start. */
  rules: string;
  /** The reason the agent gives the model, read from the answer. */
  reasonOf: (answer: unknown) => string;
}

const DOCUMENTED: Documented[] = [
  {
    name: "Gemini CLI",
    rules: "Menisk does not read your Gemini CLI policy rules: a queued command goes around",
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
    off: { file: { hooksConfig: { enabled: false } }, setting: "hooksConfig.enabled" },
    lineIn: (file) => stringAt(file, "hooks", "BeforeTool", 0, "hooks", 0, "command"),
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
      expect(jsonAt(answer, "decision")).toBe("deny");
      return stringAt(answer, "reason");
    },
  },
  {
    name: "GitHub Copilot CLI",
    rules: "Menisk does not read your GitHub Copilot CLI tool rules: a queued command goes around",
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
    off: { file: { version: 1, disableAllHooks: true }, setting: "disableAllHooks" },
    lineIn: (file) => stringAt(file, "hooks", "preToolUse", 0, "bash"),
    installed: (line) => ({
      version: 1,
      hooks: { preToolUse: [{ type: "command", bash: line, timeoutSec: 2 }] },
    }),
    reasonOf: (answer) => {
      expect(jsonAt(answer, "permissionDecision")).toBe("deny");
      return stringAt(answer, "permissionDecisionReason");
    },
  },
];

let root: string;
let home: string;
let stranger: Stranger;
beforeEach(() => {
  stranger = new Stranger("agents");
  ({ root, home } = stranger);
});
afterEach(() => stranger.remove());

const menisk = (command: string, env = {}) => stranger.menisk([command], { env });

describe.each(DOCUMENTED)("$name", (agent) => {
  const folder = () => mkdirSync(join(home, agent.folder), { recursive: true });
  const path = () => join(home, agent.folder, agent.file);
  const read = () => parseJson(readFileSync(path(), "utf8"));
  const installed = async () => {
    folder();
    await menisk("install");
    return read();
  };
  const shapeOf = () => {
    const found = AGENTS.find((one) => one.name === agent.name);
    if (!found) throw new Error(`no agent ${agent.name}`);
    return found.shape;
  };

  test("install writes the shape its documentation gives, in a file that did not exist", async () => {
    folder();
    const { output, errors, code } = await menisk("install");
    expect([errors, code]).toEqual(["", 0]);
    expect(output.split("\n")[0]).toBe("Added the Menisk hook to 1 coding agent.");
    expect(output.split("\n")[1]).toEndWith(`: ~/${agent.folder}/${agent.file}`);
    expect(output).toContain(agent.rules);
    const file = read();
    expect(file).toEqual(agent.installed(agent.lineIn(file)));
    expect(agent.lineIn(file)).toBe('"$HOME/.local/bin/menisk" hook || exit 0');
    // Run twice, nothing changes.
    const before = readFileSync(path(), "utf8");
    const again = (await menisk("install")).output;
    expect(again).toContain("already there");
    expect(again).toContain(agent.rules);
    expect(readFileSync(path(), "utf8")).toBe(before);
  });

  test("the line of the earlier versions, ending on exit 1, is rewritten and said to be updated", async () => {
    folder();
    mkdirSync(dirname(path()), { recursive: true });
    const old = JSON.stringify(agent.installed('"$HOME/.local/bin/menisk" hook || exit 1'));
    writeFileSync(path(), old);
    const { output } = await menisk("install");
    expect(output.split("\n")[0]).toBe("Updated the Menisk hook in 1 coding agent.");
    expect(agent.lineIn(read())).toEndWith("hook || exit 0");
  });

  test("a home without this agent gets nothing of it", async () => {
    await menisk("install");
    expect(readdirSync(home)).toEqual([".local"]);
  });

  test("a file that is not JSON is left as it is, with what to add by hand", async () => {
    folder();
    mkdirSync(dirname(path()), { recursive: true });
    writeFileSync(path(), "{ nope");
    const { output } = await menisk("install");
    expect(output).toContain("  Left as it is, because it is not valid JSON.");
    expect(output).toContain(`  To use the hook, add this to it by hand: ${hookByHand(shapeOf())}`);
    expect(readFileSync(path(), "utf8")).toBe("{ nope");
  });

  test("a setting of the person's that turns every hook off is said, like Claude Code's", async () => {
    folder();
    mkdirSync(dirname(path()), { recursive: true });
    writeFileSync(path(), JSON.stringify(agent.off.file));
    const { output } = await menisk("install");
    expect(output).toContain(`(${agent.off.setting}): it will not run`);
  });

  test("uninstall takes back its hook and nothing of the person's", async () => {
    folder();
    await menisk("install");
    const { output } = await menisk("uninstall");
    expect(output.split("\n")[0]).toBe("Removed the Menisk hook from 1 coding agent.");
    // A file that install made is deleted whole, and no folder it made is left behind it.
    expect(existsSync(path())).toBe(false);
    expect(existsSync(dirname(path()))).toBe(dirname(agent.file) === ".");
  });

  test("uninstall keeps a file of its own that holds something of the person's, version included", async () => {
    folder();
    const mine = agent.installed('"$HOME/.local/bin/menisk" hook || exit 0');
    mkdirSync(dirname(path()), { recursive: true });
    writeFileSync(path(), JSON.stringify({ ...mine, note: "mine" }));
    await menisk("uninstall");
    const { hooks: _, ...left } = mine;
    expect(read()).toEqual({ ...left, note: "mine" });
  });

  describe("its hook line, run as the agent runs it, from a home where nothing has run", () => {
    test("refuses a heavy command, in the words of the agent, with a reason the model reads", async () => {
      const line = agent.lineIn(await installed());
      const { output, errors, code } = await stranger.shell(line, {
        input: JSON.stringify(agent.shell(root, "pnpm type-check")),
      });
      expect([errors, code]).toEqual(["", 0]);
      expect(agent.reasonOf(parseJson(output))).toContain("run --");
    });

    test("says nothing of a light command, nor of another tool whose text looks heavy", async () => {
      const line = agent.lineIn(await installed());
      for (const call of [agent.shell(root, "ls"), agent.other(root)]) {
        expect(await stranger.shell(line, { input: JSON.stringify(call) })).toEqual({
          output: "",
          errors: "",
          code: 0,
        });
      }
    });

    // Whatever goes wrong must look to every agent like a silent pass: exit 0, nothing on stdout.
    const silent = async (line: string, input: unknown) => {
      const { output, code } = await stranger.shell(line, {
        input: typeof input === "string" ? input : JSON.stringify(input),
      });
      expect([output, code]).toEqual(["", 0]);
    };
    const program = (body: string) => stranger.put(home, body);

    test("a missing program, a program that fails or crashes: a silent pass", async () => {
      const line = agent.lineIn(await installed());
      const call = agent.shell(root, "pnpm type-check");
      program("exit 1");
      await silent(line, call);
      program("exit 2");
      await silent(line, call);
      program("kill -SEGV $$");
      await silent(line, call);
      rmSync(join(home, ".local"), { recursive: true });
      await silent(line, call);
    });

    test("input that is not JSON, or a question no agent known asks: a silent pass", async () => {
      const line = agent.lineIn(await installed());
      await silent(line, "not json");
      await silent(line, "");
      await silent(line, {});
      // What Cursor sends to a hook before a shell command.
      await silent(line, { command: "pnpm type-check", cwd: root, sandbox: false });
      // What Copilot sends in the VS Code form (PascalCase), for a command that is light.
      await silent(line, {
        session_id: "s1",
        hook_event_name: "PreToolUse",
        cwd: root,
        tool_name: "Bash",
        tool_input: { command: "ls" },
      });
    });

    test("a database that is corrupt, or rules that are not JSON: a silent pass", async () => {
      const line = agent.lineIn(await installed());
      mkdirSync(join(home, ".menisk"), { recursive: true });
      writeFileSync(join(home, ".menisk", "queue.db"), "this is not a database");
      writeFileSync(join(home, ".menisk", "rules.json"), "{");
      await silent(line, agent.shell(root, "pnpm type-check"));
    });
  });
});

describe("the folder of an agent follows the variable it documents", () => {
  test("Gemini CLI: GEMINI_CLI_HOME holds .gemini, in place of the home", async () => {
    const elsewhere = join(root, "elsewhere");
    mkdirSync(join(elsewhere, ".gemini"), { recursive: true });
    const { output } = await menisk("install", { GEMINI_CLI_HOME: elsewhere });
    expect(output).toContain(`Gemini CLI: ${elsewhere}/.gemini/settings.json`);
    expect(readdirSync(join(elsewhere, ".gemini"))).toEqual(["settings.json"]);
    expect(readdirSync(home)).toEqual([".local"]);
  });

  test("GitHub Copilot CLI: COPILOT_HOME replaces ~/.copilot", async () => {
    const elsewhere = join(root, "copilot-elsewhere");
    mkdirSync(elsewhere);
    await menisk("install", { COPILOT_HOME: elsewhere });
    expect(readdirSync(join(elsewhere, "hooks"))).toEqual(["menisk.json"]);
    expect(readdirSync(home)).toEqual([".local"]);
  });
});

describe("uninstall leaves nothing behind that Menisk made, and nothing of the person's", () => {
  const hooks = () => join(home, ".copilot", "hooks");

  test("Copilot: the copy made by an update goes with the file, and the hooks folder stays when it holds another file", async () => {
    mkdirSync(join(home, ".copilot"));
    await menisk("install");
    // An earlier version wrote the line ending on exit 1: the update keeps a copy of that file.
    writeFileSync(
      join(hooks(), "menisk.json"),
      JSON.stringify({
        version: 1,
        hooks: {
          preToolUse: [
            { type: "command", bash: '"$HOME/.local/bin/menisk" hook || exit 1', timeoutSec: 2 },
          ],
        },
      }),
    );
    await menisk("install");
    expect(readdirSync(hooks()).filter((name) => name.includes(".menisk-"))).toHaveLength(1);
    writeFileSync(join(hooks(), "hers.json"), "{}");
    const { output } = await menisk("uninstall");
    expect(output).toContain("GitHub Copilot CLI: ~/.copilot/hooks/menisk.json");
    expect(readdirSync(hooks())).toEqual(["hers.json"]);
  });

  test("a settings file that install had to create goes, with no copy, and the folder of the agent stays", async () => {
    const folders = [".claude", ".codex", ".gemini"].map((name) => join(home, name));
    for (const folder of folders) mkdirSync(folder);
    await menisk("install");
    const { output } = await menisk("uninstall");
    expect(output).toStartWith("Removed the Menisk hook from 3 coding agents.");
    expect(output).not.toContain("cop");
    expect(folders.map((folder) => readdirSync(folder))).toEqual([[], [], []]);
  });

  test("a settings file that was there, empty, stays, with its copies", async () => {
    mkdirSync(join(home, ".codex"));
    writeFileSync(join(home, ".codex", "hooks.json"), "{}\n");
    await menisk("install");
    await menisk("uninstall");
    expect(readFileSync(join(home, ".codex", "hooks.json"), "utf8")).toBe("{}\n");
    expect(readdirSync(join(home, ".codex"))).toHaveLength(3);
  });

  test("Copilot: the hooks folder goes when nothing else is in it", async () => {
    mkdirSync(join(home, ".copilot"));
    await menisk("install");
    await menisk("uninstall");
    expect(readdirSync(join(home, ".copilot"))).toEqual([]);
  });
});

describe("no link on the way from the folder of an agent to its file", () => {
  test("a hooks folder of Copilot that is a link is left alone, and so is what it points to", async () => {
    const real = join(root, "dotfiles-hooks");
    mkdirSync(real);
    mkdirSync(join(home, ".copilot"));
    symlinkSync(real, join(home, ".copilot", "hooks"));
    const { output } = await menisk("install");
    // The folder that is a link is the one named, and no file that is not there is asked for.
    expect(output).toContain("GitHub Copilot CLI: ~/.copilot/hooks");
    expect(output).toContain(
      "  Left as it is, because it is a link, so nothing was written through it.",
    );
    expect(output).toContain(
      "  To use the hook, add this to a .json file in the folder ~/.copilot/hooks leads to by hand: ",
    );
    expect(output).not.toContain("menisk.json");
    expect((await menisk("uninstall")).output).toContain(
      "  Left as it is, because it is a link, so nothing was written through it.",
    );
    expect(readdirSync(real)).toEqual([]);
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

  test("what Copilot sends in the VS Code form is read as the form of Claude Code and Codex, not as its own", () => {
    const pascal = {
      session_id: "s1",
      cwd: "/",
      hook_event_name: "PreToolUse",
      tool_name: "Bash",
      tool_input: { command: "ls" },
    };
    expect(AGENTS.filter((agent) => agent.ask(pascal)).map((agent) => agent.name)).toEqual([
      "Claude Code",
      "Codex",
    ]);
  });

  test("garbage, and what Cursor sends, are read by none", () => {
    const cursor = { command: "ls", cwd: "/", sandbox: false };
    for (const call of [null, 3, "x", [], {}, { command: 3 }, { tool_input: "ls" }, cursor]) {
      expect(AGENTS.filter((agent) => agent.ask(call))).toEqual([]);
    }
  });
});

describe("a third agent is a file of agents/ and a line of its index", () => {
  test("a made-up agent installs, is asked, answers and uninstalls with no other change", async () => {
    const { flatShape } = await import("../../src/domain/hook-file.ts");
    const { install } = await import("../../src/cli/install.ts");
    const { uninstall } = await import("../../src/cli/uninstall.ts");
    const folder = join(root, "made-up");
    mkdirSync(folder);
    const fake = {
      name: "Made-up",
      shortName: "Made-up",
      folderVariable: "MADE_UP_HOME",
      folder: () => folder,
      file: "rules.json",
      permissionRules: "What the made-up agent says of its rules.",
      refusals: () => ({ rules: [], unread: [] }),
      shape: flatShape({ event: "before", field: "run", extra: {} }),
      processes: /\/made-up$/,
      ask: (input: unknown) =>
        typeof input === "object" && input !== null && "made-up" in input
          ? { command: String(input["made-up"]), cwd: "/" }
          : undefined,
      answer: (reason: string) => ({ no: reason }),
    };
    const said = piped(install([], [fake]));
    expect(said).toContain(`${folder}/rules.json`);
    expect(said).toContain(fake.permissionRules);
    const file = parseJson(readFileSync(join(folder, "rules.json"), "utf8"));
    expect(stringAt(file, "hooks", "before", 0, "run")).toEndWith("hook || exit 0");
    const asked = askedBy({ "made-up": "pnpm test" }, [fake, ...AGENTS]);
    expect(asked?.question).toEqual({ command: "pnpm test", cwd: "/" });
    expect(asked?.agent.answer("why")).toEqual({ no: "why" });
    expect(askedBy({ "made-up": "ls" })).toBeUndefined();
    expect(piped(uninstall([], [fake]))).toContain("Removed the Menisk hook");
    expect(existsSync(join(folder, "rules.json"))).toBe(false);
  });
});
