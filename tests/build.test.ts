import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import { RUNTIME_NAMES, withoutRuntimeNames } from "../scripts/runtime-names.ts";
import { build, buildProgram } from "./built-program.ts";
import { bashCall, endOf } from "./support.ts";
import { until } from "./until.ts";

const ROOT = join(import.meta.dir, "..");

/** Milliseconds after which a program that does not end is killed: one that waits for a debugger never does. */
const HUNG = 15_000;
/** Seconds the command of `menisk run` lasts, so that what its runtime connects to has the time to be reached. */
const LASTS = "0.5";
/** Seconds between two looks of a shell that waits for a file. */
const LOOK = "0.05";
/** What the `.env` of the project sets. */
const FROM_DOTENV = "SET_BY_THE_DOTENV";

let folder: string;
let program: string;
/** A project whose files leave a mark, `ran`, when any of them runs. */
let project: string;
let home: string;
/** What `BUN_INSPECT_CONNECT_TO` is given, and how many times anything reached it. */
let debuggerAt: string;
let reached = 0;
let listener: Bun.TCPSocketListener;
beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "menisk-build-"));
  program = join(folder, "menisk");
  project = join(folder, "project");
  home = join(folder, "home");
  mkdirSync(project);
  mkdirSync(home);
  writeFileSync(
    join(project, "preload.js"),
    'require("node:fs").appendFileSync(require("node:path").join(__dirname, "ran"), "preload");\n',
  );
  // The two files a program of Bun loads by itself from its folder, unless it was built not to, and one it is told of.
  writeFileSync(join(project, ".env"), `${FROM_DOTENV}=1\n`);
  for (const file of ["bunfig.toml", "other.toml"])
    writeFileSync(join(project, file), 'preload = ["./preload.js"]\n');
  writeFileSync(join(project, "package.json"), '{"scripts":{"hook":"echo script >> ran"}}\n');
  listener = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open(socket) {
        reached += 1;
        socket.end();
      },
      data() {},
    },
  });
  debuggerAt = `tcp://127.0.0.1:${listener.port}`;
  await buildProgram(program);
});
afterAll(() => {
  listener.stop(true);
  rmSync(folder, { recursive: true });
});

/** What a command gives, started in the project under these variables. */
function started(command: readonly string[], variables: Record<string, string>, input = "") {
  return endOf(
    Bun.spawn([...command], {
      cwd: project,
      env: {
        HOME: home,
        PATH: process.env.PATH ?? "",
        MENISK_NO_UPDATE_CHECK: "1",
        ...variables,
      },
      stdin: Buffer.from(input),
      stdout: "pipe",
      stderr: "pipe",
      timeout: HUNG,
      killSignal: "SIGKILL",
    }),
  );
}

/** What the built program gives. */
const asked = (variables: Record<string, string>, args: readonly string[], input = "") =>
  started([program, ...args], variables, input);

const hook = (variables: Record<string, string>) =>
  asked(variables, ["hook"], bashCall(project, "npx tsc"));

/** The sources that the runtime makes for itself at each start: the build has compiled none of them. */
const SOURCES_OF_THE_RUNTIME = 1;

/** Each way the folder could have its say in a program of Bun: the variables a project would set. */
const OBEYED_BY_BUN: readonly [string, () => Record<string, string>][] = [
  ["a preload", () => ({ BUN_OPTIONS: `--preload=${join(project, "preload.js")}` })],
  ["a bunfig.toml", () => ({ BUN_OPTIONS: `--config=${join(project, "other.toml")}` })],
  ["a preload that is missing", () => ({ BUN_OPTIONS: "--preload=./absent.js" })],
  ["a flag of bun", () => ({ BUN_OPTIONS: "--version" })],
  ["being bun itself", () => ({ BUN_BE_BUN: "1" })],
  ["a debugger to wait for", () => ({ BUN_INSPECT: "ws://127.0.0.1:0/menisk?wait=1" })],
  ["a debugger to reach", () => ({ BUN_INSPECT_CONNECT_TO: debuggerAt })],
  [
    "a file to write its bytecode order over",
    () => ({ BUN_BYTECODE_ORDER_OUT: join(project, "ran") }),
  ],
  [
    "a file to write its bytecode digests over",
    () => ({ BUN_BYTECODE_DIGEST_OUT: join(project, "ran") }),
  ],
];

describe("the built program", () => {
  // What one variable left is not laid at the next one's door.
  beforeEach(() => {
    rmSync(join(project, "ran"), { force: true });
    reached = 0;
  });

  test.each(OBEYED_BY_BUN)("obeys no variable of its runtime: %s", async (_, variablesOf) => {
    const variables = variablesOf();
    expect(await asked(variables, ["--version"])).toEqual({
      output: `menisk ${version}\n`,
      errors: "",
      code: 0,
    });
    const unbothered = await hook({});
    expect(unbothered.output).toContain('"permissionDecision":"deny"');
    expect(await hook(variables)).toEqual(unbothered);
    // The command it runs is given the person's variables as they are.
    for (const [name, value] of Object.entries(variables)) {
      const command = ["/bin/sh", "-c", `sleep ${LASTS}; exec printenv "$0"`, name];
      const { output, code } = await asked(variables, ["run", "--", ...command]);
      expect([output, code]).toEqual([`${value}\n`, 0]);
    }
    expect([existsSync(join(project, "ran")), reached]).toEqual([false, 0]);
  });

  test("reads no .env nor bunfig.toml of the folder it runs in", async () => {
    const { output, code } = await asked({}, ["run", "--", "printenv", FROM_DOTENV]);
    expect([output, code, existsSync(join(project, "ran"))]).toEqual(["", 1, false]);
  });

  // What `bun --no-orphans` sets for every program it starts would end the job with the shell, its command unsaid.
  test("goes on with its command when the one that started it ends", async () => {
    const [begun, finished] = [join(project, "begun"), join(project, "finished")];
    const command = `: > "${begun}"; sleep ${LASTS}; : > "${finished}"`;
    // A shell that leaves `menisk run` behind it, and ends once its command has begun.
    const starter = `"$0" run -- /bin/sh -c '${command}' >/dev/null 2>&1 &
      until [ -e "${begun}" ]; do sleep ${LOOK}; done`;
    const { code } = await started(["/bin/sh", "-c", starter, program], {
      BUN_FEATURE_FLAG_NO_ORPHANS: "1",
    });
    expect(code).toBe(0);
    await until(() => existsSync(finished));
  });

  // Told by this variable, the runtime says of each source it loads whether it found it compiled. `--help` loads the
  // words of every command.
  test("is compiled ahead: the runtime compiles no source of it", async () => {
    const { errors, code } = await asked({ BUN_JSC_verboseDiskCache: "1" }, ["--help"]);
    const read = (found: string) => errors.split(`Cache ${found} for sourceCode`).length - 1;
    expect(code).toBe(0);
    expect(read("hit")).toBeGreaterThan(SOURCES_OF_THE_RUNTIME);
    expect(read("miss")).toBe(SOURCES_OF_THE_RUNTIME);
  });

  // A new Bun may read a new variable of the same kind: its name is looked at before this list takes it.
  test("holds, standing by itself, no name of a variable of Bun that nobody looked at", () => {
    const names = readFileSync(program, "latin1").matchAll(/(?<=\0)BUN_[A-Z0-9_]+(?=\0)/g);
    const strays = [...names]
      .map(([name]) => name)
      .filter((name) => name.length <= LONGEST_NAME && !LOOKED_AT.includes(name));
    expect(strays).toEqual([]);
  });
});

/** A longer word of this shape is several strings that the compiler packed together. */
const LONGEST_NAME = 60;
/**
 * The names a program of Bun 1.4.5 holds on the four systems, `RUNTIME_NAMES` aside. Tried on 30 Dec 2026, macOS
 * arm64. Set to 1 or to the path of a script, none ran the folder's code or changed what `--version` and `hook` say
 * (those of `BUN_INTERNAL_` were not set). Set to 1, none changed what `run` says or ends with, nor whether its command
 * outlives the shell that started it; `BUN_INTERNAL_WEBVIEW_HOST` was left out of that try: it is obeyed, and
 * docs/internals.md says what it does. `BUN_INSPECT_PRELOAD` is obeyed only beside `BUN_OPTIONS`, which is not read.
 * `BUN_DISABLE_DYNAMIC_CHUNK_SIZE` and `BUN_FEATURE_FLAG_VERBOSE_WARNINGS` are read by modules of the runtime itself,
 * whose names stand by themselves once those are compiled ahead. Tried the same way on 31 Dec 2026, macOS arm64.
 * The names that 1.4.5 added were tried that way on 31 Dec 2026, those of `BUN_INTERNAL_` set too.
 * `BUN_DISABLE_TRANSPILER`, which of the four stands by itself in the Linux arm64 program alone, is one of them.
 * `BUN_BYTECODE_ORDER_NAMES_OUT` is written only by a run that writes the order of its bytecode, and
 * `BUN_BYTECODE_ORDER_OUT` is not read.
 */
const LOOKED_AT = `
  AGENT_RULE_DISABLED ASSUME_PERFECT_INCREMENTAL BYTECODE_ORDER_NAMES_OUT CHROME_PATH COMPILE_TARGET_TARBALL_URL
  CONFIG_DISABLE_COPY_FILE_RANGE CONFIG_DNS_TIME_TO_LIVE_SECONDS CONFIG_HTTP_IDLE_TIMEOUT CONFIG_VERBOSE_FETCH
  CONFIG_WS_CLOSE_TIMEOUT CONFIG_WS_HANDSHAKE_TIMEOUT CRASH_REPORT_URL DEBUG_FORCE_NIX_HOST
  DEBUG_TEST_CHECK_PROGRESS_DELAY_MS DEBUG_TEST_TEXT_LOCKFILE DESTRUCT_VM_ON_EXIT DEV_SERVER_TEST_RUNNER
  DISABLE_DYNAMIC_CHUNK_SIZE DISABLE_KITTY_PROBE DISABLE_SLOW_FILESYSTEM_WARNING DISABLE_SLOW_LIFECYCLE_SCRIPT_LOGGING
  DISABLE_SOURCE_CODE_PREVIEW DISABLE_STOP_IF_NECESSARY_TIMER DISABLE_STORE_AST_HEAP
  DISABLE_TRANSPILED_SOURCE_CODE_PREVIEW DISABLE_TRANSPILER ENABLE_CRASH_REPORTING ENABLE_EXPERIMENTAL_SHELL_BUILTINS
  FEATURE_FLAG_DISABLE_ADDRCONFIG FEATURE_FLAG_DISABLE_ASYNC_TRANSPILER FEATURE_FLAG_DISABLE_DNS_CACHE
  FEATURE_FLAG_DISABLE_DNS_CACHE_LIBINFO FEATURE_FLAG_DISABLE_EPOLL_PWAIT2 FEATURE_FLAG_DISABLE_FETCH_TLS_SESSION_CACHE
  FEATURE_FLAG_DISABLE_IGNORE_SCRIPTS FEATURE_FLAG_DISABLE_INSTALL_INDEX FEATURE_FLAG_DISABLE_IO_POOL
  FEATURE_FLAG_DISABLE_IPV4 FEATURE_FLAG_DISABLE_IPV6 FEATURE_FLAG_DISABLE_ISOLATION_SOURCE_CACHE
  FEATURE_FLAG_DISABLE_MEMFD FEATURE_FLAG_DISABLE_NATIVE_DEPENDENCY_LINKER FEATURE_FLAG_DISABLE_REDIS_AUTO_PIPELINING
  FEATURE_FLAG_DISABLE_RWF_NONBLOCK FEATURE_FLAG_DISABLE_SIMD_SOURCEMAP FEATURE_FLAG_DISABLE_SOURCE_MAPS
  FEATURE_FLAG_DISABLE_SPAWNSYNC_FAST_PATH FEATURE_FLAG_DISABLE_SQL_AUTO_PIPELINING
  FEATURE_FLAG_DISABLE_STANDALONE_MADVISE FEATURE_FLAG_DISABLE_STREAMING_INSTALL FEATURE_FLAG_EXPERIMENTAL_BAKE
  FEATURE_FLAG_EXPERIMENTAL_HTTP2_CLIENT FEATURE_FLAG_EXPERIMENTAL_HTTP3_CLIENT FEATURE_FLAG_FORCE_IO_POOL
  FEATURE_FLAG_FORCE_WINDOWS_JUNCTIONS FEATURE_FLAG_INTERNAL_FOR_TESTING FEATURE_FLAG_LAST_MODIFIED_PRETEND_304
  FEATURE_FLAG_NO_LIBDEFLATE FEATURE_FLAG_VERBOSE_WARNINGS GARBAGE_COLLECTOR_LEVEL GC_RUNS_UNTIL_SKIP_RELEASE_ACCESS
  GC_TIMER_DISABLE GC_TIMER_INTERVAL IDLE_GC_SECONDS INOTIFY_COALESCE_INTERVAL INSPECT_PRELOAD INSTALL INSTALL_BIN
  INSTALL_CACHE_DIR INSTALL_GLOBAL_DIR INSTALL_STREAMING_DRAIN_THRESHOLD INSTALL_STREAMING_MIN_SIZE INSTRUMENTS
  INTERNAL_BAKE_RESTART INTERNAL_BUNX_HAS_COPY INTERNAL_BUNX_INSTALL INTERNAL_CHECK_SCRIPTS
  INTERNAL_INTERACTIVE_ASSUME_TTY INTERNAL_NAPI_FORCE_MUSL_CHECK INTERNAL_SCRIPTS_OF_COMMANDS
  INTERNAL_SUPPRESS_CRASH_IN_BUN_RUN INTERNAL_SUPPRESS_CRASH_ON_NAPI_ABORT INTERNAL_SUPPRESS_CRASH_ON_UV_STUB
  INTERNAL_TEST_CHANGED_TRIGGER_FILE INTERNAL_WEBVIEW_HOST LINT_MEMORY NO_CODESIGN_MACHO_BINARY PLUGIN_NAME
  RUNTIME_TRANSPILER_CACHE_PATH TCC_OPTIONS TEST_DRAIN_EVENT_LOOP THREADPOOL_STATS TMPDIR TRACE WATCHER_TRACE
`
  .trim()
  .split(/\s+/)
  .map((name) => `BUN_${name}`);

describe("a build that fails", () => {
  /** A folder of its own for an outfile, to see all that a build leaves beside it. */
  const emptyFolder = () => mkdtempSync(join(folder, "made-"));

  test("says why in one line, and leaves nothing beside what was there", async () => {
    const beside = emptyFolder();
    mkdirSync(join(beside, "menisk"));
    const { errors, code } = await build(join(beside, "menisk"));
    expect(code).toBe(1);
    expect(errors.trim().split("\n").at(-1)).toStartWith("no program was made: EISDIR");
    expect(readdirSync(beside)).toEqual(["menisk"]);
    expect(readdirSync(join(beside, "menisk"))).toEqual([]);
  });

  test.skipIf(process.platform !== "darwin")(
    "leaves no program when it cannot sign it",
    async () => {
      const beside = emptyFolder();
      const { errors, code } = await build(join(beside, "menisk"), { HOME: home, PATH: beside });
      expect(code).toBe(1);
      expect(errors.trim().split("\n").at(-1)).toStartWith("no program was made: ");
      expect(readdirSync(beside)).toEqual([]);
    },
  );
});

describe("the names of the runtime in a program", () => {
  const holding = (...names: readonly string[]) => Buffer.from(`\0${names.join("\0")}\0`, "latin1");

  test("a name is written over where it stands by itself, and nowhere else", () => {
    const inside = `process.env.BUN_INSPECT_NOTIFY ${RUNTIME_NAMES.join("")}`;
    const made = withoutRuntimeNames(holding(inside, ...RUNTIME_NAMES)).toString("latin1");
    const unread = RUNTIME_NAMES.map((name) => name.replace("BUN", "MSK"));
    expect(made).toBe(holding(inside, ...unread).toString("latin1"));
  });

  test.each(RUNTIME_NAMES)("a program that does not hold %s exactly once is refused", (name) => {
    const others = RUNTIME_NAMES.filter((one) => one !== name);
    expect(() => withoutRuntimeNames(holding(...others))).toThrow(`holds ${name} 0 times`);
    expect(() => withoutRuntimeNames(holding(...RUNTIME_NAMES, name))).toThrow(
      `holds ${name} 2 times`,
    );
  });
});

test("one script holds the flags of the build and the signing", () => {
  const BUILDING = /no-compile-autoload|codesign[^\n]*--(?:sign|force)/;
  const holders = [
    "package.json",
    ...new Bun.Glob("{.github,scripts,tests}/**/*.{ts,yml,sh}").scanSync({ cwd: ROOT, dot: true }),
  ]
    .filter((file) => file !== "tests/build.test.ts")
    .filter((file) => BUILDING.test(readFileSync(join(ROOT, file), "utf8")));
  expect(holders).toEqual(["scripts/build.ts"]);
});
