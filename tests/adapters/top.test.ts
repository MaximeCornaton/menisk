import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseTop, topMemory } from "../../src/adapters/macos/top.ts";
import type { OthersMemory } from "../../src/domain/holder.ts";
import { BYTES_PER_GB, BYTES_PER_KB, MINUTE } from "../../src/domain/units.ts";
import { until } from "../until.ts";

/** A limit that no test waits for. */
const NEVER = 10 * MINUTE;
const KB = BYTES_PER_KB;
const MB = KB * KB;

/** In the shape of `top -l 1 -stats pid,mem`: the figures of the machine, then the processes. */
const OUTPUT = `Processes: 500 total, 3 running, 497 sleeping, 3000 threads 
2030/01/01 12:00:00
Load Avg: 2.00, 2.00, 2.00 
PhysMem: 15G used (2000M wired, 4000M compressor), 400M unused.
VM: 200T vsize, 0B framework vsize, 10(0) swapins, 20(0) swapouts.

PID    MEM  
901    22G  
900    163M 
812    4881K
700    512B 
600    1T   
500    90M+ 
400    12M- 
0      300M 
`;

test("each unit of top is read, a change mark apart, and nothing above the names of the columns", () => {
  expect([...parseTop(OUTPUT)]).toEqual([
    [901, 22 * BYTES_PER_GB],
    [900, 163 * MB],
    [812, 4881 * KB],
    [700, 512],
    [600, KB * BYTES_PER_GB],
    [500, 90 * MB],
    [400, 12 * MB],
    [0, 300 * MB],
  ]);
});

test("a line above the names of the columns is no process, whatever it looks like", () => {
  expect([...parseTop("12    34M\nPID    MEM  \n901    1K")]).toEqual([[901, KB]]);
});

test("an empty output, and one that is not what was asked for, tell of nothing", () => {
  expect(parseTop("").size).toBe(0);
  expect(parseTop("901    22G\n900    163M").size).toBe(0);
  expect(parseTop("PID    COMMAND  MEM\n901    a  22G").size).toBe(0);
});

test("of a cut output only the whole rows are read", () => {
  expect([...parseTop("PID    MEM  \n901    22G  \n900    16")]).toEqual([
    [901, 22 * BYTES_PER_GB],
  ]);
});

test("a program that is not there, fails or says nothing tells of nothing", async () => {
  for (const command of [["/no/such/top"], ["false"], ["true"]]) {
    expect((await topMemory({ command })).size).toBe(0);
  }
});

/** A program that says a whole answer and stays: its pid is in `pidFile`. */
const hanging = (pidFile: string) => [
  "sh",
  "-c",
  `echo $$ > "${pidFile}"; printf 'PID MEM\\n1 1M\\n'; exec sleep 30`,
];
const gone = (pid: number) => () => {
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
};

/** What the asking of a program that stays gives when `asked` ends it, and that the program is gone with it. */
async function ended(asked: (command: string[], pidFile: string) => Promise<OthersMemory>) {
  const folder = mkdtempSync(join(tmpdir(), "menisk-top-"));
  const pidFile = join(folder, "pid");
  expect((await asked(hanging(pidFile), pidFile)).size).toBe(0);
  await until(gone(Number(readFileSync(pidFile, "utf8"))));
  rmSync(folder, { recursive: true });
}

test("a program that outlasts the limit tells of nothing and is killed", async () => {
  await ended((command) => topMemory({ command, limit: 500 }));
});

test("a reading that is no longer wanted tells of nothing and its program is killed", async () => {
  await ended(async (command, pidFile) => {
    const unwanted = new AbortController();
    const asked = topMemory({ command, unwanted: unwanted.signal, limit: NEVER });
    await until(() => existsSync(pidFile));
    unwanted.abort();
    return asked;
  });
});
