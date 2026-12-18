import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { slashed } from "../words.ts";
import { MAIN, TestMachine } from "./machine.ts";

setDefaultTimeout(60_000);

let machine: TestMachine;
let settings: string;
beforeEach(() => {
  machine = new TestMachine();
  settings = join(machine.home, ".claude", "settings.json");
});
afterEach(() => machine.stop());

const BARE_PATH = "/usr/bin:/bin";
const menisk = async (command: string, path = process.env.PATH ?? BARE_PATH, env = {}) => {
  const done = await machine.result(
    machine.start([process.execPath, MAIN, command], { env: { PATH: path, ...env } }),
  );
  return { ...done, output: slashed(done.output), errors: slashed(done.errors) };
};
const WINDOWS = process.platform === "win32";

/** What is said of the program, as a person reads it (with `/`, as `slashed` makes the output): written out per system. */
const words = (home: string) =>
  WINDOWS
    ? {
        notInPath: `~/.local/bin is not in your PATH: run this in PowerShell, then open a new terminal: $k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true); $p = $k.GetValue('Path', '', 'DoNotExpandEnvironmentNames'); $d = '%USERPROFILE%/.local/bin'; $f = '${slashed(join(home, ".local", "bin"))}'; if (($p -split ';') -notcontains $d -and ($p -split ';') -notcontains $f) { $k.SetValue('Path', $(if ($p) { "$d;$p" } else { $d }), 'ExpandString'); $k.Close(); [Environment]::SetEnvironmentVariable('MENISK_NOTIFY', $null, 'User') } else { $k.Close() }`,
        inPath: "~/.local/bin is in your PATH.",
        tryIt: "Try: ~/.local/bin/menisk.exe status",
        deleteProgram: "To delete the program: Remove-Item ~/.local/bin/menisk.exe",
        deleteData: "To delete its queue, history and rules: Remove-Item -Recurse ~/.menisk",
      }
    : {
        notInPath:
          '~/.local/bin is not in your PATH: add this to your shell profile: export PATH="$HOME/.local/bin:$PATH"',
        inPath: "~/.local/bin is in your PATH.",
        tryIt: "Try: ~/.local/bin/menisk status",
        deleteProgram: "To delete the program: rm ~/.local/bin/menisk",
        deleteData: "To delete its queue, history and rules: rm -r ~/.menisk",
      };

const claude = (text: string) => {
  mkdirSync(dirname(settings), { recursive: true });
  writeFileSync(settings, text);
};
const copies = () => readdirSync(dirname(settings)).filter((name) => name.includes(".menisk-"));
const COMMAND = '"$HOME/.local/bin/menisk" hook || exit 0';

describe("menisk install", () => {
  test("adds the hook, keeps the rest and a copy, and says it in three lines", async () => {
    const before = JSON.stringify({ model: "sonnet", hooks: { PostToolUse: [] } }, null, 2);
    claude(`${before}\n`);
    const { output, errors, code } = await menisk(
      "install",
      `${join(machine.home, ".local", "bin")}${delimiter}${BARE_PATH}`,
    );
    const lines = output.trim().split("\n");
    expect([errors, code, lines.length]).toEqual(["", 0, 3]);
    expect(lines[0]).toStartWith("Added the Menisk hook to ~/.claude/settings.json (copy kept as ");
    expect(lines[2]).toBe("Try: menisk status");
    const after = JSON.parse(readFileSync(settings, "utf8"));
    expect(Object.keys(after)).toEqual(["model", "hooks"]);
    expect(after.hooks).toEqual({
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
    expect(output).toStartWith("The Menisk hook is already in ~/.claude/settings.json.");
    expect([readFileSync(settings, "utf8"), readdirSync(dirname(settings))]).toEqual([
      once,
      folder,
    ]);
  });

  test("a PATH without ~/.local/bin is told how to add it, and the try uses the full name", async () => {
    claude("{}\n");
    const { output } = await menisk("install", BARE_PATH);
    expect(output).toContain(words(machine.home).notInPath);
    expect(output.trim().split("\n")[2]).toBe(words(machine.home).tryIt);
  });

  test("a PATH that has it says so", async () => {
    claude("{}\n");
    const { output } = await menisk(
      "install",
      `${join(machine.home, ".local", "bin")}${delimiter}${BARE_PATH}`,
    );
    expect(output.split("\n")[1]).toBe(words(machine.home).inPath);
  });

  // git often sets HOME to a folder of its own: Git Bash reads $HOME from it, so the program is looked for there.
  // `~` is the profile in PowerShell: a folder below it is told with `~`, one outside it is told whole.
  test.skipIf(!WINDOWS)(
    "the program is looked for in $HOME, which is not the profile, and told where it is",
    async () => {
      claude("{}\n");
      const inside = join(machine.home, "githome");
      const outside = mkdtempSync(join(tmpdir(), "menisk-githome-"));
      try {
        mkdirSync(inside, { recursive: true });
        const profileFolder = join(machine.home, ".local", "bin");
        for (const githome of [inside, outside]) {
          const homeFolder = join(githome, ".local", "bin");
          const env = { HOME: githome };
          const shown = githome === inside ? "~/githome/.local/bin" : `'${slashed(homeFolder)}'`;
          const program =
            githome === inside
              ? "~/githome/.local/bin/menisk.exe"
              : `'${slashed(join(homeFolder, "menisk.exe"))}'`;
          expect(
            (await menisk("install", `${homeFolder}${delimiter}${BARE_PATH}`, env)).output,
          ).toContain(`${shown} is in your PATH.`);
          const lacking = await menisk("install", `${profileFolder}${delimiter}${BARE_PATH}`, env);
          expect(lacking.output).toContain(`${shown} is not in your PATH`);
          expect(lacking.output).toContain(`Try: ${program} status`);
          expect(lacking.output).not.toContain("~/.local/bin");
          const bye = await menisk("uninstall", BARE_PATH, env);
          expect(bye.output).toContain(`To delete the program: Remove-Item ${program}`);
        }
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }
    },
  );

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
    const first = output.split("\n")[0] ?? "";
    expect(first).toStartWith("Left ~/.claude/settings.json as it is, because it ");
    expect(first).toContain(JSON.stringify(COMMAND));
    expect(readdirSync(dirname(settings))).toEqual(["settings.json"]);
    expect(readFileSync(settings, "utf8")).toBe(text ?? "{}");
  });

  test("without Claude Code it says so, makes no folder, and the rest works", async () => {
    const { output, code } = await menisk("install");
    expect(code).toBe(0);
    // Windows has no hook for the agents that do not say their shell: Claude Code alone is looked for.
    expect(output).toStartWith(
      process.platform === "win32"
        ? "No coding agent was found (no ~/.claude)"
        : "No coding agent was found (no ~/.claude, no ~/.codex, no ~/.gemini, no ~/.copilot)",
    );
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
    expect(slashed(output)).toStartWith("Added the Menisk hook to ~/config/settings.json");
    expect(JSON.parse(readFileSync(join(elsewhere, "settings.json"), "utf8")).hooks).toBeDefined();
    expect(readdirSync(machine.home)).not.toContain(".claude");
  });

  test("success is not said of a hook that cannot run: settings that turn every hook off", async () => {
    claude('{"disableAllHooks": true}');
    const { output } = await menisk("install");
    expect(output.split("\n")[0]).toContain("disableAllHooks");
    expect(output.split("\n")[0]).toContain("will not run");
  });

  // A folder that nobody may write is a POSIX mode: chmod makes none on Windows.
  test.skipIf(process.platform === "win32")(
    "a folder it may not write is left alone, with what to add by hand, and the exit is 0",
    async () => {
      if (process.getuid?.() === 0) return;
      claude("{}\n");
      chmodSync(dirname(settings), 0o500);
      try {
        const { output, errors, code } = await menisk("install");
        expect([errors, code]).toEqual(["", 0]);
        expect(output.split("\n")[0]).toStartWith(
          "Left ~/.claude/settings.json as it is, because the system refuses it (EACCES). To use the hook, add this to it by hand: ",
        );
      } finally {
        chmodSync(dirname(settings), 0o755);
      }
      expect(readFileSync(settings, "utf8")).toBe("{}\n");
    },
  );

  test("a ~/.claude that is a link is left alone like a settings file that is one", async () => {
    mkdirSync(join(machine.home, "dotfiles"));
    writeFileSync(join(machine.home, "dotfiles", "settings.json"), "{}");
    symlinkSync(join(machine.home, "dotfiles"), join(machine.home, ".claude"));
    const { output } = await menisk("install");
    expect(output).toStartWith("Left ~/.claude/settings.json as it is, because it is a link.");
    expect(readFileSync(join(machine.home, "dotfiles", "settings.json"), "utf8")).toBe("{}");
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
      expect.stringMatching(
        /^Removed the Menisk hook from ~\/.claude\/settings.json \(copy kept as /,
      ),
      expect.stringMatching(
        /^Copies of your settings kept by Menisk, as the files were \(secrets included\): ~\/.claude\/settings.json.menisk-\d+, ~\/.claude\/settings.json.menisk-\d+$/,
      ),
      expect.stringMatching(
        process.platform === "win32"
          ? /^To delete them: Remove-Item '[^']+\/.claude\/settings.json.menisk-\d+', '[^']+\/.claude\/settings.json.menisk-\d+'$/
          : /^To delete them: rm '[^']+\/.claude\/settings.json.menisk-\d+' '[^']+\/.claude\/settings.json.menisk-\d+'$/,
      ),
      words(machine.home).deleteProgram,
      words(machine.home).deleteData,
    ]);
    expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual(JSON.parse(before));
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
    expect(output).toStartWith("The Menisk hook was not in ~/.claude/settings.json.");
    expect([readFileSync(settings, "utf8"), copies()]).toEqual(['{"model":"x"}', []]);
  });

  test("takes back its hook from a settings file it left alone, only when it is the person's call", async () => {
    claude(
      '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"log-it.sh && /x/menisk hook || exit 1"}]}]}}',
    );
    const before = readFileSync(settings, "utf8");
    const { output } = await menisk("uninstall");
    expect(output).toStartWith("The Menisk hook was not in ~/.claude/settings.json.");
    expect(readFileSync(settings, "utf8")).toBe(before);
  });

  test("settings that are not JSON stay, with what to delete by hand", async () => {
    claude("{ nope");
    const { output } = await menisk("uninstall");
    expect(output).toStartWith(
      "Left ~/.claude/settings.json as it is, because it is not valid JSON.",
    );
    expect(readFileSync(settings, "utf8")).toBe("{ nope");
  });
});

test("--version tells the version of package.json", async () => {
  const { version } = JSON.parse(readFileSync(join(import.meta.dir, "../../package.json"), "utf8"));
  expect((await menisk("--version")).output).toBe(`menisk ${version}\n`);
});
