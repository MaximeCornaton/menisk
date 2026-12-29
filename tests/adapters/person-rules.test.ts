import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { claudeRefusals } from "../../src/adapters/agents/claude.ts";
import { codexRefusals } from "../../src/adapters/agents/codex.ts";
import { geminiRefusals } from "../../src/adapters/agents/gemini.ts";
import { sessionFolders } from "../../src/adapters/session-folders.ts";
import { refusalsOn } from "../../src/app/refusals-on.ts";
import { simpleCommands } from "../../src/domain/shell-line.ts";

const VARIABLES = ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "GEMINI_CLI_HOME"];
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

  test("of a profile of macOS are told as not read", () => {
    write("preferences/com.anthropic.claudecode.plist", "x");
    expect(claude().unread).toEqual([at("preferences", "com.anthropic.claudecode.plist")]);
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

  test("hold what an administrator requires", () => {
    write(
      "system/requirements.toml",
      '[rules]\nprefix_rules = [ { pattern = [{ token = "npm" }, { any_of = ["ci"] }], decision = "forbidden" } ]\n',
    );
    expect(patterns(codex())).toEqual(["npm ci"]);
  });
});

test("of Gemini CLI no file is read, and each one there is told", () => {
  const found = [
    "gemini/.gemini/settings.json",
    "gemini/.gemini/policies/a.toml",
    "project/.gemini/settings.json",
    "system/system-defaults.json",
  ];
  for (const path of found) write(path, "x");
  const { rules, unread } = geminiRefusals([at("project")], [at("system")]);
  expect(rules).toEqual([]);
  expect([...unread].sort()).toEqual(found.map((path) => at(path)).sort());
});

describe("the one door to the rules of a session", () => {
  const speaking = (folder: string | undefined, line: string, env = {}) => {
    const person = refusalsOn(folder, undefined, env);
    const commands = simpleCommands(line, folder ?? "/");
    return commands.flatMap((command) => person.speakOf(command)).map(({ pattern }) => pattern);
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
