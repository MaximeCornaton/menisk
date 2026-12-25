import { expect, test } from "bun:test";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writtenLines } from "./written.ts";

const SCRIPT = "scripts/prices-pull-request.sh";
const TABLE = "src/domain/prices.json";
const BRANCH = "prices-page";

/** The script of prices, standing in: it writes the page given by the test and ends as the test says. */
const READING = `
if (process.env.PAGE) await Bun.write("${TABLE}", process.env.PAGE);
console.log("what differs");
process.exit(Number(process.env.ENDS));
`;
/** `gh`, standing in: each call is written down, and the list of pull requests is what the test says. */
const GH = `#!/bin/sh
echo "$1 $2" >> "$GH_CALLS"
if [ "$1 $2" = "pr list" ]; then echo "$OPEN"; fi
if [ "$1 $2" = "pr create" ]; then exit "\${CREATE_ENDS:-0}"; fi
`;

/** A repository with its remote, as the checkout of the workflow finds it, and the stand-ins. */
async function repository() {
  const root = mkdtempSync(join(tmpdir(), "menisk-prices-"));
  const [remote, bin] = [join(root, "remote"), join(root, "bin")];
  const env = {
    PATH: `${bin}:${process.env.PATH}`,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: "1",
    GH_CALLS: join(root, "calls"),
  };
  const run = async (cwd: string, command: string[], more: Record<string, string> = {}) => {
    const child = Bun.spawn(command, {
      cwd,
      env: { ...env, ...more },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    return { output, code };
  };
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), GH);
  chmodSync(join(bin, "gh"), 0o755);

  const seed = join(root, "seed");
  for (const folder of ["scripts", "src/domain"])
    mkdirSync(join(seed, folder), { recursive: true });
  copyFileSync(join(import.meta.dir, "..", SCRIPT), join(seed, SCRIPT));
  writeFileSync(join(seed, "scripts/prices.ts"), READING);
  writeFileSync(join(seed, TABLE), "first\n");
  const identity = ["-c", "user.name=a", "-c", "user.email=a@users.noreply.github.com"];
  await run(root, ["git", "init", "--quiet", "--bare", "--initial-branch=main", remote]);
  await run(seed, ["git", "init", "--quiet", "--initial-branch=main"]);
  await run(seed, ["git", "add", "."]);
  await run(seed, ["git", ...identity, "commit", "--quiet", "-m", "start"]);
  await run(seed, ["git", "push", "--quiet", remote, "main"]);

  let clones = 0;
  return {
    /** One run of the workflow: a new clone, the page it reads, and what `gh` answers. */
    async day(given: { page?: string; ends: number; open?: number; createEnds?: number }) {
      const clone = join(root, `clone-${++clones}`);
      await run(root, ["git", "clone", "--quiet", remote, clone]);
      rmSync(env.GH_CALLS, { force: true });
      const { code } = await run(clone, ["sh", SCRIPT], {
        ENDS: String(given.ends),
        OPEN: String(given.open ?? 0),
        CREATE_ENDS: String(given.createEnds ?? 0),
        ...(given.page ? { PAGE: given.page } : {}),
      });
      return { code, gh: writtenLines(env.GH_CALLS) };
    },
    /** The commits of the branch above main, and what its table says. */
    async proposed() {
      const log = await run(remote, ["git", "log", "--format=%an|%s|%b", `main..${BRANCH}`]);
      const table = await run(remote, ["git", "show", `${BRANCH}:${TABLE}`]);
      return { commits: log.output.split("\n").filter(Boolean), table: table.output };
    },
    remove: () => rmSync(root, { recursive: true }),
  };
}

const CHECKS = "workflow run";
const [LIST, CREATE] = ["pr list", "pr create"];

async function withRepository(
  use: (repo: Awaited<ReturnType<typeof repository>>) => Promise<void>,
) {
  const repo = await repository();
  try {
    await use(repo);
  } finally {
    repo.remove();
  }
}

test("a page that differs is proposed once, and each new reading goes on top of the same branch", () =>
  withRepository(async (repo) => {
    expect(await repo.day({ page: "second\n", ends: 1 })).toEqual({
      code: 0,
      gh: [CHECKS, LIST, CREATE],
    });
    // The page as the branch has it: nothing to commit, and the pull request is open.
    expect(await repo.day({ ends: 0, open: 1 })).toEqual({ code: 0, gh: [LIST] });
    expect(await repo.day({ page: "third\n", ends: 1, open: 1 })).toEqual({
      code: 0,
      gh: [CHECKS, LIST],
    });
    const { commits, table } = await repo.proposed();
    expect(table).toBe("third\n");
    expect(commits.filter((line) => line.startsWith("github-actions[bot]|"))).toHaveLength(2);
    expect(commits[0]).toContain("what differs");
  }));

test("a page equal to the table proposes nothing", () =>
  withRepository(async (repo) => {
    expect(await repo.day({ ends: 0 })).toEqual({ code: 0, gh: [] });
  }));

test("a pull request that could not be opened is asked again the next day", () =>
  withRepository(async (repo) => {
    expect((await repo.day({ page: "second\n", ends: 1, createEnds: 1 })).code).not.toBe(0);
    expect(await repo.day({ ends: 0 })).toEqual({ code: 0, gh: [LIST, CREATE] });
  }));

test.each([
  { what: "a page that cannot be read", ends: 2 },
  { what: "a table half written", ends: 2, page: "ha" },
  { what: "a script that failed with nothing written", ends: 1 },
])("$what fails the run and proposes nothing", ({ what: _, ...reading }) =>
  withRepository(async (repo) => {
    const day = await repo.day(reading);
    expect(day.code).not.toBe(0);
    expect(day.gh).toEqual([]);
  }),
);
