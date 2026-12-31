import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { constants, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { removeEndedRunFolders, runFolderPrefix } from "../scripts/run-folders.ts";
import { thisProcess } from "../src/adapters/processes.ts";
import { present } from "../src/domain/present.ts";
import { alive } from "./support.ts";
import { until } from "./until.ts";
import { writtenLines } from "./written.ts";

const ROOT = join(import.meta.dir, "..");
const DOOR = join(ROOT, "scripts", "test.ts");

let folder: string;
/** What a door started by a test is given as the folder for temporary files: the run makes its own in it. */
let given: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-door-"));
  given = join(folder, "given");
  mkdirSync(given);
});
afterEach(() => rmSync(folder, { recursive: true }));

/** A test file of one test, which does `body`: with `node:fs`, `tmpdir` and `join` at hand. */
function testFile(body: string): string {
  const file = join(folder, "one.test.ts");
  writeFileSync(
    file,
    `import { test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
test("one", async () => { ${body} });
`,
  );
  return file;
}

/** The pid that a started test wrote in `file`, undefined until then. */
function toldPid(file: string): number | undefined {
  const [line] = writtenLines(file);
  return line === undefined ? undefined : Number(line);
}

/** A program started by a test of this run, which is a worker of the door: one started by hand is told nothing of it. */
const byHand = (program: string[]) => ({
  cmd: [process.execPath, ...program],
  cwd: ROOT,
  env: { ...process.env, BUN_TEST_WORKER_ID: undefined, TMPDIR: given },
});

test("bun test run by hand is refused at once, with the command to use", () => {
  // A file of its own, which passes: without the refusal the run would succeed.
  const run = Bun.spawnSync(byHand(["test", testFile("")]));
  expect(run.stderr.toString()).toContain("menisk: run the tests with bun scripts/test.ts");
  expect(run.exitCode).toBe(1);
});

/** A test that leaves a folder of its own behind, with a folder in it that nobody may open. */
const LEAVES_SEALED = `
const left = fs.mkdtempSync(join(tmpdir(), "left-"));
fs.mkdirSync(join(left, "sealed"));
fs.writeFileSync(join(left, "sealed", "file"), "");
fs.chmodSync(join(left, "sealed"), 0);`;

test("a run that fails leaves nothing of what its tests left, sealed folders included", () => {
  const run = Bun.spawnSync(byHand([DOOR, testFile(`${LEAVES_SEALED} throw new Error("fails");`)]));
  expect(run.exitCode).toBe(1);
  expect(readdirSync(given)).toEqual([]);
});

test.each(["SIGINT", "SIGTERM", "SIGHUP", "SIGALRM"] as const)(
  "%s ends the run with its tests, and nothing of them is left",
  async (signal) => {
    const told = join(folder, "told");
    const body = `${LEAVES_SEALED}
fs.writeFileSync(${JSON.stringify(told)}, process.pid + "\\n");
await Bun.sleep(60_000);`;
    const door = Bun.spawn({
      ...byHand([DOOR, testFile(body)]),
      stdout: "ignore",
      stderr: "ignore",
    });
    const pid = await until(() => toldPid(told));
    try {
      door.kill(signal);
      // The tests are ended by SIGTERM, and the door says so.
      expect(await door.exited).toBe(128 + constants.signals.SIGTERM);
      await until(() => alive([pid]).length === 0);
      expect(readdirSync(given)).toEqual([]);
    } finally {
      if (alive([pid]).length > 0) process.kill(pid, "SIGKILL");
    }
  },
);

test("a door leaves the folder of a run still going, and removes that of one that was killed", async () => {
  const told = join(folder, "told");
  const body = `${LEAVES_SEALED}
fs.writeFileSync(${JSON.stringify(told)}, process.pid + "\\n");
await Bun.sleep(60_000);`;
  // In a group of its own, so that the door is killed with what it started, as by a time limit.
  const door = Bun.spawn({
    ...byHand([DOOR, testFile(body)]),
    detached: true,
    stdout: "ignore",
    stderr: "ignore",
  });
  const pid = await until(() => toldPid(told));
  const passing = join(folder, "passing.test.ts");
  writeFileSync(passing, 'import { test } from "bun:test";\ntest("passes", () => {});\n');
  const another = () => Bun.spawnSync(byHand([DOOR, passing])).exitCode;
  const running = readdirSync(given);
  try {
    expect(running).toHaveLength(1);
    expect(another()).toBe(0);
    expect(readdirSync(given)).toEqual(running);
  } finally {
    process.kill(-door.pid, "SIGKILL");
  }
  await door.exited;
  await until(() => alive([pid]).length === 0);
  expect(readdirSync(given)).toEqual(running);
  expect(another()).toBe(0);
  expect(readdirSync(given)).toEqual([]);
});

/** A folder in `given` named as that of a run that is over: the pid of this process, which started at another moment. */
function endedRunFolder(): string {
  const { pid, born } = thisProcess();
  return join(given, `${runFolderPrefix({ pid, born: `${born}0` })}Ab12Cd`);
}

const USER = userInfo().uid;

test("the folder of a run whose pid another process has now is removed", () => {
  mkdirSync(endedRunFolder());
  removeEndedRunFolders(given, USER);
  expect(readdirSync(given)).toEqual([]);
});

test("the folder of another user is left", () => {
  mkdirSync(endedRunFolder());
  removeEndedRunFolders(given, USER + 1);
  expect(readdirSync(given)).toHaveLength(1);
});

test("what is not named as the folder of a run, or is no folder, is left", () => {
  const outside = join(folder, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "kept"), "");
  // A name that says no process: nothing tells that its run is over.
  mkdirSync(join(given, "menisk-tests-Ab12Cd"));
  mkdirSync(join(given, "other"));
  symlinkSync(outside, endedRunFolder());
  writeFileSync(`${endedRunFolder()}-file`, "");
  const before = readdirSync(given);
  removeEndedRunFolders(given, USER);
  expect(readdirSync(given)).toEqual(before);
  expect(readdirSync(outside)).toEqual(["kept"]);
});

/** Root removes from a folder that is read only, and opens a sealed one. */
const ROOT_USER = process.getuid?.() === 0;

/** A folder outside the run, read only, holding one file: what a removal that follows a link would reach. */
function outsideFolder(): string {
  const outside = join(folder, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "kept"), "");
  chmodSync(outside, 0o500);
  return outside;
}

/** As it was made: its mode and what it holds. */
function expectUntouched(outside: string): void {
  expect(statSync(outside).mode & 0o777).toBe(0o500);
  expect(readdirSync(outside)).toEqual(["kept"]);
}

// The link is in a folder that is read only: the first removal is refused and leaves it, so that it is walked.
test.skipIf(ROOT_USER)(
  "a link that a test leaves is removed, and what it names is not touched",
  () => {
    const outside = outsideFolder();
    const body = `const held = fs.mkdtempSync(join(tmpdir(), "held-"));
fs.symlinkSync(${JSON.stringify(outside)}, join(held, "link"));
fs.chmodSync(held, 0o500);`;
    try {
      expect(Bun.spawnSync(byHand([DOOR, testFile(body)])).exitCode).toBe(0);
      expectUntouched(outside);
      expect(readdirSync(given)).toEqual([]);
    } finally {
      chmodSync(outside, 0o700);
    }
  },
);

// The folder that holds the run's is read only too, so that the link stays in its place and is walked.
test.skipIf(ROOT_USER)("a run's folder that a test replaced by a link is not followed", () => {
  const outside = outsideFolder();
  const body = `const run = tmpdir(), holds = dirname(run);
fs.rmSync(run, { recursive: true });
fs.symlinkSync(${JSON.stringify(outside)}, run);
fs.chmodSync(holds, 0o500);`;
  try {
    const run = Bun.spawnSync(byHand([DOOR, testFile(body)]));
    expect(run.stderr.toString()).toContain("menisk: a temporary folder of a run is left");
    expectUntouched(outside);
  } finally {
    chmodSync(given, 0o700);
    chmodSync(outside, 0o700);
  }
});

test.skipIf(ROOT_USER)(
  "a folder of an ended run that cannot be removed is said, and no more",
  () => {
    const stale = endedRunFolder();
    mkdirSync(stale);
    chmodSync(given, 0o500);
    const said = spyOn(console, "error").mockImplementation(() => {});
    try {
      removeEndedRunFolders(given, USER);
      expect(said.mock.calls).toEqual([[`menisk: a temporary folder of a run is left: ${stale}`]]);
    } finally {
      said.mockRestore();
      chmodSync(given, 0o700);
    }
  },
);

test.skipIf(ROOT_USER)(
  "a folder of the run that cannot be removed is said, and the verdict stays that of the tests",
  () => {
    // Nothing can be taken out of a folder that is read only: here the one that holds the run's.
    const run = Bun.spawnSync(byHand([DOOR, testFile("fs.chmodSync(dirname(tmpdir()), 0o500);")]));
    try {
      expect(run.stderr.toString()).toContain("menisk: a temporary folder of a run is left");
      expect(run.exitCode).toBe(0);
    } finally {
      chmodSync(given, 0o700);
    }
  },
);

/** Makes folders in the one it is given and removes them without a pause, for longer than the run that starts it. */
const CHURNS = `
const fs = require("node:fs"), end = Date.now() + 20_000;
const each = (act) => { for (let i = 0; i < 100; i++) try { act(process.argv[1] + "/" + i); } catch {} };
while (Date.now() < end) { each(fs.mkdirSync); each(fs.rmdirSync); }`;

// Whether the removal gets through is a matter of timing: that what stays is said holds either way.
test("a folder of the run that a detached program still writes in is said when it stays", async () => {
  const told = join(folder, "told");
  const body = `const root = fs.mkdtempSync(join(tmpdir(), "churned-"));
const child = Bun.spawn([process.execPath, "-e", ${JSON.stringify(CHURNS)}, root], { detached: true, stdio: ["ignore", "ignore", "ignore"] });
child.unref();
fs.writeFileSync(${JSON.stringify(told)}, child.pid + "\\n");
while (fs.readdirSync(root).length === 0) await Bun.sleep(1);`;
  const run = Bun.spawnSync(byHand([DOOR, testFile(body)]));
  const said = run.stderr.toString().includes("menisk: a temporary folder of a run is left");
  const pid = present(toldPid(told), "pid of the program that churns");
  process.kill(pid, "SIGKILL");
  await until(() => alive([pid]).length === 0);
  expect(run.exitCode).toBe(0);
  expect(said).toBe(readdirSync(given).length > 0);
});

/** Past the 5 s that `bun test` gives a test: only the limit of the preload lets it end. */
const PAST_THE_LIMIT_OF_BUN = 5_500;

// Signal 0 reaches nobody: without the guard, this test harms nothing.
test.each([0, -0, -1])("a signal to %p, which is no process a test started, is a fault", (pid) => {
  expect(() => process.kill(pid, 0)).toThrow("its pid was not told");
});

test("a test has longer than the limit of bun", () => Bun.sleep(PAST_THE_LIMIT_OF_BUN));
