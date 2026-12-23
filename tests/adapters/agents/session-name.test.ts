import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionFacts } from "../../../src/adapters/agents/claude.ts";

const sessionNameOf = async (pid: number, proof: Parameters<typeof sessionFacts>[1]) =>
  (await sessionFacts(pid, proof))?.name;

let folder: string;
let before: string | undefined;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-sessions-"));
  mkdirSync(join(folder, "sessions"));
  before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = folder;
});
afterEach(() => {
  if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = before;
  rmSync(folder, { recursive: true, force: true });
});

const STARTED = "Thu Dec 17 08:22:47 2026";
const write = (pid: number, body: unknown) =>
  writeFileSync(join(folder, "sessions", `${pid}.json`), JSON.stringify(body));
/** What the system says of a process: its program and its start. */
const proof = (program: string, started: string | undefined) => ({
  program: () => program,
  started: async () => started,
});

test("a session is called what its agent calls it, once the process is shown to be the one that wrote it", async () => {
  write(42, { name: " payment refactor ", procStart: STARTED });
  expect(await sessionNameOf(42, proof("/x/claude", STARTED))).toBe("payment refactor");
});

test("a pid that was reused is not named: another program, or another start", async () => {
  write(42, { name: "old session", procStart: STARTED });
  expect(await sessionNameOf(42, proof("/bin/zsh", STARTED))).toBeUndefined();
  expect(await sessionNameOf(42, proof("/x/claude", "Fri Dec 18 09:00:00 2026"))).toBeUndefined();
  expect(await sessionNameOf(42, proof("/x/claude", undefined))).toBeUndefined();
});

test("absence, garbage, an empty name and a file without its start are tolerated: no name", async () => {
  write(2, { name: "  ", procStart: STARTED });
  write(3, { name: 7, procStart: STARTED });
  write(4, { name: "no start" });
  writeFileSync(join(folder, "sessions", "1.json"), "{ nope");
  const named = proof("/x/claude", STARTED);
  const names = await Promise.all([1, 2, 3, 4, 99].map((pid) => sessionNameOf(pid, named)));
  expect(names).toEqual([undefined, undefined, undefined, undefined, undefined]);
});

test("a file that is not a plain small file is never read: it could block, or cost", async () => {
  writeFileSync(
    join(folder, "sessions", "5.json"),
    `{"name":"x","procStart":"${STARTED}","pad":"${"a".repeat(70_000)}"}`,
  );
  expect(await sessionNameOf(5, proof("/x/claude", STARTED))).toBeUndefined();
  mkdirSync(join(folder, "sessions", "6.json"));
  expect(await sessionNameOf(6, proof("/x/claude", STARTED))).toBeUndefined();
  const made = Bun.spawnSync(["mkfifo", join(folder, "sessions", "7.json")]);
  if (made.exitCode === 0)
    expect(await sessionNameOf(7, proof("/x/claude", STARTED))).toBeUndefined();
});

test("a session is working when its file says busy, since the time it says", async () => {
  write(42, { procStart: STARTED, status: "busy", statusUpdatedAt: 1_800_000_000_000 });
  expect((await sessionFacts(42, proof("/x/claude", STARTED)))?.state).toEqual({
    is: "working",
    since: 1_800_000_000_000,
  });
});

test("a state that was never seen, or one with no time, shows nothing", async () => {
  write(1, { procStart: STARTED, status: "idle", statusUpdatedAt: 1 });
  write(2, { procStart: STARTED, status: "toString", statusUpdatedAt: 1 });
  write(3, { procStart: STARTED, status: "busy" });
  write(4, { procStart: STARTED, status: 5, statusUpdatedAt: 1 });
  for (const pid of [1, 2, 3, 4])
    expect((await sessionFacts(pid, proof("/x/claude", STARTED)))?.state).toBeUndefined();
});

test("the state of a pid that was reused is not told", async () => {
  write(42, { procStart: STARTED, status: "busy", statusUpdatedAt: 1 });
  expect(await sessionFacts(42, proof("/bin/zsh", STARTED))).toBeUndefined();
});
