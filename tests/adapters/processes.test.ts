import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { realpathSync } from "node:fs";
import { niced } from "../../src/adapters/nice.ts";
import {
  identityOf,
  launch,
  memoryOf,
  namedProcesses,
  processes,
  startTimes,
  stopTree,
} from "../../src/adapters/processes.ts";
import { descendantsOf, type ProcessIdentity } from "../../src/domain/processes.ts";
import { bun, parentOf, SH, WAIT } from "../children.ts";
import { until } from "../until.ts";

setDefaultTimeout(30_000);

const started: Bun.Subprocess[] = [];
const start = (script: string) => {
  const child = Bun.spawn(bun(script), { stdout: "ignore" });
  started.push(child);
  return child;
};
/** A shell where there is a zombie to see: on macOS and Linux, a shell that becomes a sleep never reads a code. */
const startShell = (script: string) => {
  const child = Bun.spawn([SH, "-c", script], { stdout: "ignore" });
  started.push(child);
  return child;
};
afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
});

const identified = (child: Bun.Subprocess) => identityOf(child.pid) as ProcessIdentity;
const treeOf = (pid: number) => descendantsOf(processes(), pid).map((one) => one.pid);

/** What `ps` says of every process, its start in epoch seconds. */
async function ps() {
  if (process.platform === "win32") return cim();
  const child = Bun.spawn(["/bin/ps", "-axo", "pid=,ppid=,uid=,stat=,lstart="], {
    env: { LC_ALL: "C", TZ: "UTC" },
  });
  const lines = (await new Response(child.stdout).text()).split("\n").filter(Boolean);
  return lines.map((line) => {
    const [pid, parent, user, state = "", ...time] = line.trim().split(/\s+/);
    const start = Date.parse(`${time.join(" ")} UTC`) / 1000;
    return { pid: Number(pid), parent: Number(parent), user: Number(user), state, start };
  });
}

/** What Windows says of every process, by its own management interface. */
async function cim() {
  const list =
    "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1}' -f $_.ProcessId, $_.ParentProcessId }";
  const child = Bun.spawn(["powershell", "-NoProfile", "-Command", list], { stdout: "pipe" });
  const lines = (await new Response(child.stdout).text()).split("\n").filter((line) => line.trim());
  return lines.map((line) => {
    const [pid, parent] = line.trim().split(/\s+/).map(Number);
    return { pid: pid ?? 0, parent: parent ?? 0, user: 0, state: "", start: 0 };
  });
}

describe("what the system tells is what ps tells", () => {
  test("the processes, their parents and their start", async () => {
    const list = () => new Map(processes().map(({ pid, parent }) => [pid, parent]));
    const before = list();
    const told = await ps();
    const born = startTimes(told.map(({ pid }) => pid));
    const after = list();
    // A process that came, left or changed parent in between says nothing. Pid 0 is the kernel,
    // which ps leaves out.
    const byPid = new Map(told.map((one) => [one.pid, one]));
    // On Windows a parent that has ended is still named by its child: only a living one is compared.
    const lasting = [...after.keys()].filter(
      (pid) =>
        pid &&
        before.get(pid) === after.get(pid) &&
        // A parent that cannot be opened (the System process) is told as 0.
        (process.platform !== "win32" || after.get(pid) !== 0) &&
        (process.platform !== "win32" || byPid.has(byPid.get(pid)?.parent ?? 0)),
    );
    expect(lasting.length).toBeGreaterThan(3);

    expect(lasting.map((pid) => ({ pid, parent: after.get(pid) }))).toEqual(
      lasting.map((pid) => ({ pid, parent: byPid.get(pid)?.parent })),
    );
    // Linux counts a start in ticks of its boot, which ps turns into a date: only macOS gives one.
    if (process.platform !== "darwin") return;
    const mine = lasting.filter((pid) => byPid.get(pid)?.user === process.getuid?.());
    expect(mine.map((pid) => ({ pid, start: Math.floor(Number(born.get(pid)) / 1e6) }))).toEqual(
      mine.map((pid) => ({ pid, start: byPid.get(pid)?.start ?? 0 })),
    );
  });

  test("a process that has ended has no entry, even before its parent knows", async () => {
    // The parent never reads the exit code of the short one (on Windows it keeps the handle).
    const parent =
      process.platform === "win32"
        ? start(parentOf("await Bun.sleep(500);"))
        : startShell("sleep 0.5 & exec sleep 30");
    const [zombie = 0] = await until(() => {
      const children = treeOf(parent.pid);
      return children.length > 0 && children;
    });
    expect(startTimes([zombie]).has(zombie)).toBe(true);
    await until(() => !startTimes([zombie]).has(zombie));
    if (process.platform !== "win32") {
      expect((await ps()).find(({ pid }) => pid === zombie)?.state).toStartWith("Z");
    }
    expect(treeOf(parent.pid)).toEqual([]);
  });

  test("the program of a process", () => {
    const self = namedProcesses().find(({ pid }) => pid === process.pid);
    expect(self).toEqual({
      pid: process.pid,
      parent: process.ppid,
      path: realpathSync(process.execPath)
        .replaceAll("\\", "/")
        .replace(/\.exe$/i, ""),
    });
  });
});

describe("memoryOf", () => {
  const HOLD_200_MB =
    "globalThis.held = Buffer.alloc(200 * 1024 ** 2, 1); await Bun.sleep(60_000);";

  test("holds what the whole tree allocates, its root included", async () => {
    // The root stays above the one that holds, so the memory is one level below it.
    const root = start(parentOf(HOLD_200_MB));
    const held = await until(() => {
      const memory = memoryOf(processes(), root.pid);
      return memory > 0.19 && memory;
    });
    // A bun holds some 200 MB of its own on Windows: what counts is that nothing is counted twice.
    expect(held).toBeLessThan(1);
    const [holder = 0] = treeOf(root.pid);
    // Windows trims the working set of an idle process: the 200 MB may be partly out of it by now, a bun alone holds some 70 MB.
    expect(memoryOf(processes(), holder)).toBeGreaterThan(
      process.platform === "win32" ? 0.05 : 0.19,
    );
    await stopTree(identified(root), 1000);
  });

  test("a process that is gone needs nothing", async () => {
    const gone = start("");
    await gone.exited;
    expect(memoryOf(processes(), gone.pid)).toBe(0);
  });
});

describe("stopTree", () => {
  test("stops every level", async () => {
    // Three below the root: a waiter, and one that has a waiter of its own.
    const root = start(parentOf(WAIT, parentOf(WAIT)));
    const tree = await until(() => {
      const below = treeOf(root.pid);
      return below.length === 3 && below;
    });
    await stopTree(identified(root), 10_000);
    expect(startTimes([root.pid, ...tree]).size).toBe(0);
  });

  test("forces what does not stop when asked", async () => {
    const root = Bun.spawn(bun(`process.on("SIGTERM", () => {}); console.log("ready"); ${WAIT}`), {
      stdout: "pipe",
    });
    started.push(root);
    await root.stdout.getReader().read();
    await stopTree(identified(root), 300);
    const code = await root.exited;
    // A signal ends it on macOS and Linux with 128 and the number of KILL; Windows has no such code.
    if (process.platform !== "win32") expect(code).toBe(137);
    expect(startTimes([root.pid]).size).toBe(0);
  });

  test("never stops another process that was given the same pid", async () => {
    const other = start(WAIT);
    await stopTree({ pid: other.pid, born: "before" }, 300);
    expect(startTimes([other.pid]).size).toBe(1);
  });
});

describe("niced", () => {
  test("a command goes below the screen in priority", () => {
    expect(niced(["tsc", "-b"], "/bin/nice")).toEqual(["/bin/nice", "-n", "10", "tsc", "-b"]);
  });

  test("without nice in the path it still runs", () => {
    expect(niced(["tsc", "-b"], null)).toEqual(["tsc", "-b"]);
  });
});

describe("launch", () => {
  test("a command that does not exist ends with 127, as a shell says it", async () => {
    const child = launch(["menisk-no-such-command"], process.env);
    expect(await child.exited).toBe(127);
  });
});
