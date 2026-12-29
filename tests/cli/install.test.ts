import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { version } from "../../package.json";
import { CLAUDE_CODE } from "../../src/adapters/agents/claude.ts";
import { SYSTEM_PATH } from "../../src/adapters/start-program.ts";
import { installDoc } from "../../src/cli/install.ts";
import { parseJson } from "../../src/domain/json.ts";
import { SOURCE } from "../../src/domain/project.ts";
import { jsonAt, keysAt } from "../support.ts";
import { piped } from "../terminal.ts";
import { MAIN, TestMachine } from "./machine.ts";

const ADDED = { status: "added", copy: undefined, off: undefined } as const;
const UPDATED = { status: "updated", copy: undefined, off: undefined } as const;
const ALREADY = { status: "already", copy: undefined, off: undefined } as const;

let machine: TestMachine;
let settings: string;
beforeEach(() => {
  machine = new TestMachine();
  settings = join(machine.home, ".claude", "settings.json");
});
afterEach(() => machine.stop());

const menisk = (command: string, path = process.env.PATH ?? SYSTEM_PATH) =>
  machine.result(machine.start([process.execPath, MAIN, command], { env: { PATH: path } }));
const claude = (text: string) => {
  mkdirSync(dirname(settings), { recursive: true });
  writeFileSync(settings, text);
};
const copies = () => readdirSync(dirname(settings)).filter((name) => name.includes(".menisk-"));
const COMMAND = '"$HOME/.local/bin/menisk" hook || exit 0';

describe("menisk install", () => {
  test("adds the hook, keeps the rest and a copy, and says it in six lines", async () => {
    const before = JSON.stringify({ model: "sonnet", hooks: { PostToolUse: [] } }, null, 2);
    claude(`${before}\n`);
    const { output, errors, code } = await menisk(
      "install",
      `${machine.home}/.local/bin:${SYSTEM_PATH}`,
    );
    const lines = output.trim().split("\n");
    expect([errors, code, lines.length]).toEqual(["", 0, 6]);
    expect(lines[0]).toBe("Added the Menisk hook to 1 coding agent.");
    expect(lines[1]).toBe("Claude Code: ~/.claude/settings.json");
    expect(lines[2]).toStartWith("  copy kept as ~/.claude/settings.json.menisk-");
    expect(lines[3]).toStartWith(
      "  Your Bash permission rules do not match a command behind menisk run",
    );
    expect(lines[3]).toContain("The hook does not queue a command that a deny or ask rule");
    expect(lines[4]).toBe("Next: menisk status");
    expect(lines[5]).toBe(`If Menisk helps you, a star helps others find it: ${SOURCE}`);
    const after = parseJson(readFileSync(settings, "utf8"));
    expect(keysAt(after)).toEqual(["model", "hooks"]);
    expect(jsonAt(after, "hooks")).toEqual({
      PostToolUse: [],
      PreToolUse: [
        {
          matcher: "Bash",
          hooks: [{ type: "command", command: COMMAND, timeout: 2 }],
        },
      ],
    });
    expect(readFileSync(join(dirname(settings), copies()[0] ?? ""), "utf8")).toBe(`${before}\n`);
  });

  test("run twice, it changes nothing: not the file, not the folder", async () => {
    claude("{}\n");
    await menisk("install");
    const once = readFileSync(settings, "utf8");
    const folder = readdirSync(dirname(settings));
    const { output } = await menisk("install");
    expect(output).toStartWith(
      "The Menisk hook was already in 1 coding agent.\nClaude Code: ~/.claude/settings.json\n  already there\n",
    );
    // A person who updates ends here: what holds for as long as the hook is there is said again, a star is not.
    expect(output).not.toContain("star");
    expect(output).toContain("Your Bash permission rules do not match a command behind menisk run");
    expect([readFileSync(settings, "utf8"), readdirSync(dirname(settings))]).toEqual([
      once,
      folder,
    ]);
  });

  test("a PATH without ~/.local/bin is told how to add it, and the try uses the full name", async () => {
    claude("{}\n");
    const { output } = await menisk("install", SYSTEM_PATH);
    expect(output).toContain('export PATH="$HOME/.local/bin:$PATH"');
    expect(output).toContain("\nNext: ~/.local/bin/menisk status\n");
  });

  test("a PATH that has it says so", async () => {
    claude("{}\n");
    const { output } = await menisk("install", `${machine.home}/.local/bin:${SYSTEM_PATH}`);
    expect(output).not.toContain("PATH");
    expect(output).toContain("\nNext: menisk status\n");
  });

  test.each([
    ["is not valid JSON", '{ "model": '],
    ["is a link", undefined],
  ])("settings that %s stay as they are, with what to add by hand", async (_, text) => {
    if (text === undefined) {
      mkdirSync(dirname(settings), { recursive: true });
      writeFileSync(join(machine.home, "dotfiles.json"), "{}");
      symlinkSync(join(machine.home, "dotfiles.json"), settings);
    } else claude(text);
    const { output, code } = await menisk("install");
    expect(code).toBe(0);
    const lines = output.split("\n");
    expect(lines[0]).toBe("Left 1 coding agent as it is.");
    expect(lines[1]).toBe("Claude Code: ~/.claude/settings.json");
    expect(lines[2]).toStartWith("  Left as it is, because it ");
    expect(lines[3]).toStartWith("  To use the hook, add this to it by hand: ");
    expect(lines[3]).toContain(JSON.stringify(COMMAND));
    // Added by hand, the hook changes what the person's rules match all the same.
    expect(lines[4]).toContain(
      "Your Bash permission rules do not match a command behind menisk run",
    );
    expect(readdirSync(dirname(settings))).toEqual(["settings.json"]);
    expect(readFileSync(settings, "utf8")).toBe(text ?? "{}");
  });

  test("without Claude Code it says so, makes no folder, and the rest works", async () => {
    const { output, code } = await menisk("install");
    expect(code).toBe(0);
    expect(output).toStartWith("No coding agent was found, so no hook was added.\n");
    expect(output).toContain("Looked for ~/.claude, ~/.codex, ~/.gemini, ~/.copilot.");
    expect(readdirSync(machine.home)).not.toContain(".claude");
    expect((await menisk("--version")).output).toStartWith("menisk ");
  });

  test("Claude Code reads CLAUDE_CONFIG_DIR when it is set, and so does the hook", async () => {
    const elsewhere = join(machine.home, "config");
    mkdirSync(elsewhere);
    const asked = machine.start([process.execPath, MAIN, "install"], {
      env: { CLAUDE_CONFIG_DIR: elsewhere },
    });
    const { output } = await machine.result(asked);
    expect(output).toStartWith(
      "Added the Menisk hook to 1 coding agent.\nClaude Code: ~/config/settings.json\n",
    );
    expect(
      jsonAt(parseJson(readFileSync(join(elsewhere, "settings.json"), "utf8")), "hooks"),
    ).toBeDefined();
    expect(readdirSync(machine.home)).not.toContain(".claude");
  });

  test("success is not said of a hook that cannot run: settings that turn every hook off", async () => {
    claude('{"disableAllHooks": true}');
    const { output } = await menisk("install");
    expect(output).toContain("disableAllHooks");
    expect(output).toContain("will not run");
  });

  test("a folder it may not write is left alone, with what to add by hand, and the exit is 0", async () => {
    if (process.getuid?.() === 0) return;
    claude("{}\n");
    chmodSync(dirname(settings), 0o500);
    try {
      const { output, errors, code } = await menisk("install");
      expect([errors, code]).toEqual(["", 0]);
      expect(output).toContain("  Left as it is, because the system refuses it (EACCES).");
      expect(output).toContain("  To use the hook, add this to it by hand: ");
    } finally {
      chmodSync(dirname(settings), 0o755);
    }
    expect(readFileSync(settings, "utf8")).toBe("{}\n");
  });

  test("a ~/.claude that is a link is left alone like a settings file that is one", async () => {
    mkdirSync(join(machine.home, "dotfiles"));
    writeFileSync(join(machine.home, "dotfiles", "settings.json"), "{}");
    symlinkSync(join(machine.home, "dotfiles"), join(machine.home, ".claude"));
    const { output } = await menisk("install");
    expect(output).toContain("  Left as it is, because it is a link.");
    expect(readFileSync(join(machine.home, "dotfiles", "settings.json"), "utf8")).toBe("{}");
  });

  test.each([
    ["added", [ADDED, ADDED], true],
    ["added beside one that was there", [ADDED, ALREADY], false],
    ["updated", [UPDATED], false],
    ["already there", [ALREADY], false],
    ["in no agent", [], false],
  ])("a star is spoken of on the first install only: a hook %s", (_, all, spoken) => {
    const results = all.map((done) => ({ agent: CLAUDE_CODE, file: "", done }));
    expect(piped(installDoc(results, [CLAUDE_CODE], "", true)).includes("a star")).toBe(spoken);
  });

  test("takes no argument", async () => {
    const asked = machine.start([process.execPath, MAIN, "install", "--yes"]);
    expect((await machine.result(asked)).code).toBe(2);
  });
});

describe("menisk uninstall", () => {
  test("takes back the hook and nothing else, and says how to delete the rest", async () => {
    const before = `${JSON.stringify({ model: "sonnet", hooks: { PostToolUse: [] } }, null, 2)}\n`;
    claude(before);
    await menisk("install");
    const { output, code } = await menisk("uninstall");
    expect(code).toBe(0);
    expect(output.trim().split("\n")).toEqual([
      "Removed the Menisk hook from 1 coding agent.",
      "Claude Code: ~/.claude/settings.json",
      expect.stringMatching(/^ {2}copy kept as ~\/.claude\/settings.json.menisk-\d+$/),
      "To delete the rest",
      expect.stringMatching(/^Copies: 2 of your settings, .*kept by Menisk$/),
      expect.stringMatching(
        /^ {2}To delete them: rm '[^']+\/.claude\/settings.json.menisk-\d+' '[^']+\/.claude\/settings.json.menisk-\d+'$/,
      ),
      "Program: rm ~/.local/bin/menisk",
      "Data: rm -r ~/.menisk",
      "  Its queue, history and rules.",
    ]);
    expect(parseJson(readFileSync(settings, "utf8"))).toEqual(parseJson(before));
  });

  test("deletes no data: the program and ~/.menisk are still there", async () => {
    claude("{}\n");
    mkdirSync(join(machine.home, ".local", "bin"), { recursive: true });
    writeFileSync(join(machine.home, ".local", "bin", "menisk"), "program");
    await menisk("install");
    await menisk("uninstall");
    expect(readFileSync(join(machine.home, ".local", "bin", "menisk"), "utf8")).toBe("program");
    expect(readdirSync(join(machine.home, ".menisk"))).toContain("rules.json");
  });

  test("without the hook, it changes nothing", async () => {
    claude('{"model":"x"}');
    const { output } = await menisk("uninstall");
    expect(output).toStartWith(
      "No coding agent had the Menisk hook: there is none to take back.\nClaude Code: ~/.claude/settings.json\n  no hook there\n",
    );
    expect([readFileSync(settings, "utf8"), copies()]).toEqual(['{"model":"x"}', []]);
  });

  test("takes back its hook from a settings file it left alone, only when it is the person's call", async () => {
    claude(
      '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"log-it.sh && /x/menisk hook || exit 1"}]}]}}',
    );
    const before = readFileSync(settings, "utf8");
    const { output } = await menisk("uninstall");
    expect(output).toStartWith(
      "No coding agent had the Menisk hook: there is none to take back.\nClaude Code: ~/.claude/settings.json\n  no hook there\n",
    );
    expect(readFileSync(settings, "utf8")).toBe(before);
  });

  test("settings that are not JSON stay, with what to delete by hand", async () => {
    claude("{ nope");
    const { output } = await menisk("uninstall");
    expect(output).toStartWith(
      "Left 1 coding agent as it is.\nClaude Code: ~/.claude/settings.json\n  Left as it is, because it is not valid JSON.\n",
    );
    expect(readFileSync(settings, "utf8")).toBe("{ nope");
  });
});

test("--version tells the version of package.json", async () => {
  expect((await menisk("--version")).output).toBe(`menisk ${version}\n`);
});
