import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { preToolUseShape } from "../../src/adapters/agents/pre-tool-use-shape.ts";
import { isObject, parseJson } from "../../src/domain/json.ts";
import { jsonAt, stringAt } from "../support.ts";
import { MAIN } from "./machine.ts";

/** What a stranger has: a home where nothing has ever run, and the program in ~/.local/bin. */
let root: string;
let home: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-first-"));
  home = join(root, "home");
  put(home);
});
afterEach(() => rmSync(root, { recursive: true }));

/** The program of the install: the sources, started as the installed one is. */
function put(where: string, program = `exec "${process.execPath}" --no-env-file "${MAIN}" "$@"`) {
  const file = join(where, ".local", "bin", "menisk");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `#!/bin/sh\n${program}\n`, { mode: 0o755 });
  mkdirSync(join(where, ".claude"), { recursive: true });
}

const USEFUL = "/usr/bin:/bin";
async function run(
  program: string[],
  {
    input = "",
    env = {},
    at = home,
  }: { input?: string; env?: Record<string, string>; at?: string } = {},
) {
  const child = Bun.spawn(program, {
    cwd: root,
    env: { HOME: at, PATH: USEFUL, ...env },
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
const menisk = (args: string[], options = {}) =>
  run([process.execPath, "--no-env-file", MAIN, ...args], options);
const sh = (line: string, options = {}) => run(["/bin/sh", "-c", line], options);
const call = (command: string) =>
  JSON.stringify({ cwd: root, tool_name: "Bash", tool_input: { command } });
const denial = (output: string) =>
  jsonAt(parseJson(output), "hookSpecificOutput", "permissionDecision");

describe("from the install to the first refusal, on a home where nothing has ever run", () => {
  test("the hook of the settings refuses a heavy command", async () => {
    expect((await menisk(["install"])).code).toBe(0);
    const settings = parseJson(readFileSync(join(home, ".claude", "settings.json"), "utf8"));
    const line = stringAt(settings, "hooks", "PreToolUse", 0, "hooks", 0, "command");
    const { output, errors, code } = await sh(line, { input: call("pnpm type-check") });
    expect([errors, code, denial(output)]).toEqual(["", 0, "deny"]);
  });

  // A person who writes rules before the first run makes the folder, with the mode their system gives.
  test("a folder of Menisk made by hand is closed to others by the first command that writes", async () => {
    const folder = join(home, ".menisk");
    mkdirSync(folder);
    chmodSync(folder, 0o755);
    expect((await menisk(["tokens"])).code).toBe(0);
    expect(statSync(folder).mode & 0o777).toBe(0o700);
  });

  test("a machine without git has no repository, and the hook and the queue still answer", async () => {
    const noGit = { PATH: "/nonexistent" };
    const hook = await menisk(["hook"], { input: call("pnpm type-check"), env: noGit });
    expect([hook.errors, hook.code, denial(hook.output)]).toEqual(["", 0, "deny"]);
    const ran = await menisk(["run", "--", "/bin/echo", "ok"], { env: noGit });
    expect([ran.errors, ran.code, ran.output]).toEqual(["", 0, "ok\n"]);
  });
});

describe("the line of the settings, whatever the home is called", () => {
  test.each(["a b", "a'b", 'a"b', "a(b)", "a$b", "a&b", "a;b", "a`b"])(
    "a home named %p: the program is reached, and the line never refuses by itself",
    async (name) => {
      const at = join(root, name);
      put(at, 'echo reached "$@"');
      const { output, code } = await sh(preToolUseShape.line, { at });
      expect([output, code]).toEqual(["reached hook\n", 0]);
    },
  );

  test("a program that fails or is missing is a silent pass for every agent: exit 0", async () => {
    put(join(root, "failing"), "exit 2");
    expect((await sh(preToolUseShape.line, { at: join(root, "failing") })).code).toBe(0);
    expect((await sh(preToolUseShape.line, { at: join(root, "nobody") })).code).toBe(0);
  });
});

describe("what a refusal tells an agent to put before the command works from where it is read", () => {
  const reason = async (env: Record<string, string>) => {
    const answer: unknown = parseJson(
      (await menisk(["hook"], { input: call("pnpm type-check"), env })).output,
    );
    const given = isObject(answer) ? answer.hookSpecificOutput : undefined;
    if (!isObject(given) || typeof given.permissionDecisionReason !== "string")
      throw new Error("the hook gave no reason");
    return given.permissionDecisionReason;
  };

  test("menisk, when the PATH of the hook finds it", async () => {
    expect(await reason({ PATH: `${join(home, ".local", "bin")}:${USEFUL}` })).toContain(
      "put menisk run -- before it\n",
    );
  });

  test("else the program of the install, which the shell expands, and which runs", async () => {
    const said = await reason({});
    expect(said).toContain('put "$HOME/.local/bin/menisk" run -- before it\n');
    const caller = `"$HOME/.local/bin/menisk" run -- /bin/echo queued`;
    const ran = await sh(caller);
    expect([ran.errors, ran.code, ran.output]).toEqual(["", 0, "queued\n"]);
  });

  test("a command written with that path is already queued", async () => {
    const queued = await menisk(["hook"], {
      input: call('"$HOME/.local/bin/menisk" run -- pnpm type-check'),
    });
    expect([queued.output, queued.code]).toEqual(["", 0]);
  });
});

describe("a system that cannot tell what a machine allows (Linux without cgroup v2)", () => {
  const unsupported = join(import.meta.dir, "unsupported-system.ts");
  const withIt = (args: string[]) =>
    run([process.execPath, "--preload", unsupported, "--no-env-file", MAIN, ...args]);

  test("the command runs at once, beside the queue and unguarded, and both are said", async () => {
    const { output, errors, code } = await withIt([
      "run",
      "--",
      "/bin/sh",
      "-c",
      "echo ran; exit 3",
    ]);
    expect([output, code]).toEqual(["ran\n", 3]);
    expect(errors.split("\n")).toEqual([
      "menisk: this Linux has no cgroup v2, so the limits of a container are unknown, so the command runs beside the queue",
      "menisk: the memory at which the machine kills could not be read: this run is not guarded",
      "",
    ]);
  });

  test("the hook lets everything pass, without a word", async () => {
    const hook = await menisk(["hook"], { input: call("pnpm type-check") });
    expect(denial(hook.output)).toBe("deny");
    const passed = await run(
      [process.execPath, "--preload", unsupported, "--no-env-file", MAIN, "hook"],
      {
        input: call("pnpm type-check"),
      },
    );
    expect(passed).toEqual({ output: "", errors: "", code: 0 });
  });
});
