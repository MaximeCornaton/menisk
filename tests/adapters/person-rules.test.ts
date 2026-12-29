import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { claudeRefusals } from "../../src/adapters/agents/claude.ts";
import { codexRefusals } from "../../src/adapters/agents/codex.ts";
import { geminiRefusals } from "../../src/adapters/agents/gemini.ts";
import { AGENTS } from "../../src/adapters/agents/index.ts";
import * as refusalFiles from "../../src/adapters/agents/refusal-files.ts";
import { sessionFolders } from "../../src/adapters/session-folders.ts";
import { refusalsOn } from "../../src/app/refusals-on.ts";
import { askedOf } from "../../src/domain/queued-form.ts";
import { simpleCommands } from "../../src/domain/shell-line.ts";

const VARIABLES = AGENTS.map(({ folderVariable }) => folderVariable);
let root: string;
let before: Partial<Record<string, string>>;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "menisk-rules-")));
  before = Object.fromEntries(VARIABLES.map((name) => [name, process.env[name]]));
  // No folder of an agent of this machine is ever read by a test.
  process.env.CLAUDE_CONFIG_DIR = join(root, "claude");
  process.env.CODEX_HOME = join(root, "codex");
  process.env.GEMINI_CLI_HOME = join(root, "gemini");
});

afterEach(() => {
  for (const name of VARIABLES) {
    if (before[name] === undefined) delete process.env[name];
    else process.env[name] = before[name];
  }
  rmSync(root, { recursive: true, force: true });
});

const at = (...parts: string[]) => join(root, ...parts);

function write(path: string, text: string) {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), text);
}

const settings = (permissions: object) => JSON.stringify({ permissions });
const places = () => ({ folders: [at("managed")], preferences: at("preferences") });
const claude = (...folders: string[]) => claudeRefusals(folders, places());
const patterns = ({ rules }: { rules: readonly { pattern: string }[] }) =>
  rules.map(({ pattern }) => pattern);

describe("the folders of a session", () => {
  test("is the folder alone outside of a repository, each once", () => {
    mkdirSync(at("plain", "sub"), { recursive: true });
    expect(sessionFolders([at("plain", "sub"), "", at("plain", "sub")])).toEqual([
      at("plain", "sub"),
    ]);
  });

  test("goes up to the top of the repository", () => {
    mkdirSync(at("repo", ".git"), { recursive: true });
    mkdirSync(at("repo", "a", "b"), { recursive: true });
    expect(sessionFolders([at("repo", "a", "b")])).toEqual([
      at("repo", "a", "b"),
      at("repo", "a"),
      at("repo"),
    ]);
  });

  test("adds the main checkout of a linked worktree", () => {
    write("main/.git/worktrees/w/commondir", "../..\n");
    write("w/.git", `gitdir: ${at("main", ".git", "worktrees", "w")}\n`);
    expect(sessionFolders([at("w")])).toEqual([at("w"), at("main")]);
  });

  test("adds nothing for a submodule, whose folder of git has no other checkout", () => {
    mkdirSync(at("super", ".git", "modules", "m"), { recursive: true });
    write("super/m/.git", "gitdir: ../.git/modules/m\n");
    expect(sessionFolders([at("super", "m")])).toEqual([at("super", "m")]);
  });
});

describe("the rules of Claude Code", () => {
  test.each([
    "claude/settings.json",
    "claude/settings.local.json",
    "claude/remote-settings.json",
    "project/.claude/settings.json",
    "project/.claude/settings.local.json",
    "managed/managed-settings.json",
    "managed/managed-settings.d/10-policy.json",
  ])("are read from %s", (path) => {
    write(path, settings({ deny: ["Bash(npm install *)"] }));
    expect(claude(at("project"))).toEqual({
      rules: [{ pattern: "npm install *", source: at(path) }],
      unread: [],
    });
  });

  test("of the machine are looked for where each system has them", () => {
    const read = spyOn(refusalFiles, "readRefusals").mockReturnValue({ rules: [], unread: [] });
    claudeRefusals([]);
    const asked = read.mock.calls.map(([file]) => file);
    read.mockRestore();
    for (const folder of [
      "/Library/Application Support/ClaudeCode",
      "/etc/claude-code",
      "/mnt/c/Program Files/ClaudeCode",
    ]) {
      expect(asked).toContain(`${folder}/managed-settings.json`);
    }
  });

  test("are those that deny or ask, of the shell, about a command", () => {
    write(
      "claude/settings.json",
      settings({
        deny: ["Bash(a)", "Bash", "Bash(*)", "Read(x)", 3],
        ask: ["Bash(b:*)"],
        allow: ["Bash(c)"],
      }),
    );
    expect(patterns(claude())).toEqual(["a", "b:*"]);
  });

  test("are read with a byte order mark", () => {
    write("claude/settings.json", `\uFEFF${settings({ deny: ["Bash(a)"] })}`);
    expect(patterns(claude())).toEqual(["a"]);
  });

  test.each(["// mine\n{}", "[]", '{"permissions": 3}', '{"permissions": {"deny": "Bash(a)"}}'])(
    "are told as not read in %p",
    (text) => {
      write("claude/settings.json", text);
      expect(claude()).toEqual({ rules: [], unread: [at("claude", "settings.json")] });
    },
  );

  test.each(["", userInfo().username])(
    "of a profile of macOS, for all or for %p, are told as not read",
    (user) => {
      const profile = join("preferences", user, "com.anthropic.claudecode.plist");
      write(profile, "x");
      expect(claude().unread).toEqual([at(profile)]);
    },
  );

  test("of a folder in place of a file, or of a file past any size of one, are told as not read", () => {
    mkdirSync(at("claude", "settings.json"), { recursive: true });
    write(
      "claude/settings.local.json",
      `${settings({ deny: ["Bash(a)"] })}${" ".repeat(5_000_000)}`,
    );
    const { rules, unread } = claude();
    expect(rules).toEqual([]);
    expect(unread).toEqual(
      ["settings.json", "settings.local.json"].map((name) => at("claude", name)),
    );
  });

  test("in a folder that cannot be listed are told as not read", () => {
    const folder = at("managed", "managed-settings.d");
    mkdirSync(folder, { recursive: true });
    chmodSync(folder, 0o000);
    try {
      expect(claude().unread).toEqual([folder]);
    } finally {
      chmodSync(folder, 0o700);
    }
  });
});

const INSTALL = 'prefix_rule(pattern=["npm", "install"], decision="forbidden")';
const codex = () => codexRefusals([at("project")], at("system"));

describe("the rules of Codex", () => {
  test.each(["codex/rules/default.rules", "system/rules/a.rules", "project/.codex/rules/a.rules"])(
    "are read from %s",
    (path) => {
      write(path, INSTALL);
      expect(patterns(codex())).toEqual(["npm install"]);
    },
  );

  test("are one for each combination of alternatives, and not what a comment says", () => {
    write(
      "codex/rules/a.rules",
      `# decision = "prompt"
prefix_rule(
    pattern = ["npm", ["install", "i"]],  # both
    decision = "prompt",
    match = ["npm i x"],
)
prefix_rule(pattern = ["ls"])
prefix_rule(pattern = ["cat"], decision = "allow")`,
    );
    expect(patterns(codex())).toEqual(["npm install", "npm i"]);
  });

  test("take a computed word for any, and name a file whose rule says no word", () => {
    write("codex/rules/a.rules", 'prefix_rule(pattern=["npm", VERB + "x"], decision="forbidden")');
    expect(patterns(codex())).toEqual(["npm *"]);
    write("codex/rules/a.rules", 'prefix_rule(pattern=WORDS, decision="forbidden")');
    expect(codex()).toEqual({ rules: [], unread: [at("codex", "rules", "a.rules")] });
  });

  test.each(["system", "codex"])("hold what %s/requirements.toml requires", (folder) => {
    write(
      `${folder}/requirements.toml`,
      '[rules]\nprefix_rules = [ { pattern = [{ token = "npm" }, { any_of = ["ci"] }], decision = "forbidden" } ]\n',
    );
    expect(patterns(codex())).toEqual(["npm ci"]);
  });

  test("read a word as any past the most combinations of one rule", () => {
    const choices = JSON.stringify(Array.from({ length: 20 }, (_, place) => `a${place}`));
    write(
      "codex/rules/a.rules",
      `prefix_rule(pattern=[${choices}, ${choices}], decision="prompt")`,
    );
    expect(patterns(codex())).toEqual(Array.from({ length: 20 }, (_, place) => `a${place} *`));
  });

  test.each([
    'prefix_rule(**{"pattern": ["npm"], "decision": "forbidden"})',
    'prefix_rule(pattern=["npm"], **MORE)',
    'deny = prefix_rule\ndeny(pattern=["npm"], decision="forbidden")',
  ])("name a file as not read for %p, and keep its other rules", (text) => {
    write("codex/rules/a.rules", `${text}\n${INSTALL}`);
    expect(codex()).toEqual({
      rules: [{ pattern: "npm install", source: at("codex", "rules", "a.rules") }],
      unread: [at("codex", "rules", "a.rules")],
    });
  });
});

const gemini = () => geminiRefusals([at("project")], [at("system")]);

describe("the rules of Gemini CLI", () => {
  test("are not read: each policy file and each settings file that cannot be parsed is told", () => {
    const found = [
      "gemini/.gemini/settings.json",
      "gemini/.gemini/policies/a.toml",
      "project/.gemini/settings.json",
      "system/system-defaults.json",
    ];
    for (const path of found) write(path, "x");
    const { rules, unread } = gemini();
    expect(rules).toEqual([]);
    expect([...unread].sort()).toEqual(found.map((path) => at(path)).sort());
  });

  test.each([
    { tools: { exclude: ["run_shell_command(rm)"] } },
    { policyPaths: ["x"] },
    { adminPolicyPaths: ["x"] },
  ])("are in settings that hold %p", (held) => {
    write("project/.gemini/settings.json", JSON.stringify(held));
    expect(gemini().unread).toEqual([at("project", ".gemini", "settings.json")]);
  });

  test.each([
    { tools: { core: ["run_shell_command(ls)"] } },
    { tools: { confirmationRequired: ["run_shell_command"] } },
    { tools: { exclude: [] } },
    { policyPaths: [], adminPolicyPaths: [] },
  ])("are not in settings that hold %p, which lets no queued command around", (held) => {
    write("project/.gemini/settings.json", JSON.stringify(held));
    expect(gemini()).toEqual({ rules: [], unread: [] });
  });

  test("are not in settings that hold only other things, as our hook", () => {
    write(
      "gemini/.gemini/settings.json",
      JSON.stringify({ hooks: { BeforeTool: [] }, tools: { allowed: ["run_shell_command"] } }),
    );
    expect(gemini()).toEqual({ rules: [], unread: [] });
  });
});

describe("the one door to the rules of a session", () => {
  const speaking = (folder: string | undefined, line: string, env = {}) => {
    const person = refusalsOn(folder, undefined, env);
    const commands = askedOf(line, simpleCommands(line, folder ?? "/"));
    return commands.flatMap(({ asked }) => person.speakOf(asked)?.pattern ?? []);
  };

  test("reads every agent, whoever asks, and each rule once", () => {
    write("project/.claude/settings.json", settings({ deny: ["Bash(npm install *)"] }));
    write("codex/rules/a.rules", 'prefix_rule(pattern=["cargo"], decision="forbidden")');
    expect(speaking(at("project"), "npm install x")).toEqual(["npm install *"]);
    expect(speaking(at("project"), "cargo build")).toEqual(["cargo"]);
    expect(speaking(at("project"), "git status")).toEqual([]);
  });

  test("reads the folder an agent says the session started in", () => {
    write("project/.claude/settings.json", settings({ deny: ["Bash(npm *)"] }));
    mkdirSync(at("elsewhere"), { recursive: true });
    expect(speaking(at("elsewhere"), "npm ci")).toEqual([]);
    const env = { CLAUDE_PROJECT_DIR: at("project") };
    expect(speaking(at("elsewhere"), "npm ci", env)).toEqual(["npm *"]);
    expect(speaking(undefined, "npm ci", env)).toEqual(["npm *"]);
  });
});
