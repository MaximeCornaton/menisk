import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { preToolUseShape } from "../../src/adapters/agents/pre-tool-use-shape.ts";
import { SYSTEM_PATH } from "../../src/adapters/start-program.ts";
import { isObject, parseJson } from "../../src/domain/json.ts";
import { bashCall, jsonAt, stringAt } from "../support.ts";
import { fromSources } from "./machine.ts";
import { Stranger } from "./stranger.ts";

let stranger: Stranger;
let root: string;
let home: string;
beforeEach(() => {
  stranger = new Stranger("first");
  ({ root, home } = stranger);
  // Claude Code has run in this home.
  mkdirSync(join(home, ".claude"));
});
afterEach(() => stranger.remove());

const menisk = (args: string[], options = {}) => stranger.menisk(args, options);
const call = (command: string) => bashCall(root, command);
const denial = (output: string) =>
  jsonAt(parseJson(output), "hookSpecificOutput", "permissionDecision");

describe("from the install to the first refusal, on a home where nothing has ever run", () => {
  test("the hook of the settings refuses a heavy command", async () => {
    expect((await menisk(["install"])).code).toBe(0);
    const settings = parseJson(readFileSync(join(home, ".claude", "settings.json"), "utf8"));
    const line = stringAt(settings, "hooks", "PreToolUse", 0, "hooks", 0, "command");
    const { output, errors, code } = await stranger.shell(line, { input: call("pnpm type-check") });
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

  test.each([
    ["without git", undefined],
    ["whose git is stopped before it answers", "kill -9 $$"],
    ["whose git answers nothing", "exit 0"],
  ])("a machine %s has no repository, and the hook and the queue still answer", async (_, does) => {
    const bin = join(root, "bin");
    if (does !== undefined) stranger.program(bin, "git", does);
    const noGit = { PATH: bin };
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
      stranger.put(at, 'echo reached "$@"');
      const { output, code } = await stranger.shell(preToolUseShape.line, { home: at });
      expect([output, code]).toEqual(["reached hook\n", 0]);
    },
  );

  test("a program that fails or is missing is a silent pass for every agent: exit 0", async () => {
    stranger.put(join(root, "failing"), "exit 2");
    expect((await stranger.shell(preToolUseShape.line, { home: join(root, "failing") })).code).toBe(
      0,
    );
    expect((await stranger.shell(preToolUseShape.line, { home: join(root, "nobody") })).code).toBe(
      0,
    );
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
    expect(await reason({ PATH: `${join(home, ".local", "bin")}:${SYSTEM_PATH}` })).toContain(
      "put menisk run -- before it\n",
    );
  });

  test("else the program of the install, which the shell expands, and which runs", async () => {
    const said = await reason({});
    expect(said).toContain('put "$HOME/.local/bin/menisk" run -- before it\n');
    const caller = `"$HOME/.local/bin/menisk" run -- /bin/echo queued`;
    const ran = await stranger.shell(caller);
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
  const withIt = (args: string[]) => stranger.run([...fromSources(unsupported), ...args]);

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
      "menisk: the memory at which the machine kills, or its pressure, cannot be read: this run is not guarded",
      "",
    ]);
  });

  test("the hook lets everything pass, without a word", async () => {
    const hook = await menisk(["hook"], { input: call("pnpm type-check") });
    expect(denial(hook.output)).toBe("deny");
    const passed = await stranger.run([...fromSources(unsupported), "hook"], {
      input: call("pnpm type-check"),
    });
    expect(passed).toEqual({ output: "", errors: "", code: 0 });
  });
});

describe("a system Menisk does not know", () => {
  const unknown = join(import.meta.dir, "unknown-platform.ts");
  const withIt = (args: string[], options = {}) =>
    stranger.run([...fromSources(unknown), ...args], options);

  test.each([["status"], ["run", "--", "/bin/echo", "x"]].map((args) => ({ args })))(
    "is refused in a sentence, never taken for macOS: $args",
    async ({ args }) => {
      const { output, errors } = await withIt(args);
      expect([output, errors]).toEqual([
        "",
        "menisk: Menisk runs on macOS and Linux, and on Windows inside WSL2: not on freebsd\n",
      ]);
    },
  );

  test("the hook lets everything pass, without a word", async () => {
    expect(await withIt(["hook"], { input: call("pnpm type-check") })).toEqual({
      output: "",
      errors: "",
      code: 0,
    });
  });
});
