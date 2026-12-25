import { expect, test } from "bun:test";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TABLE } from "../scripts/prices.ts";
import { writtenLines } from "./written.ts";

const SCRIPT = "scripts/prices-pull-request.sh";
const BRANCH = "prices-page";

/** The script of prices, standing in: it reads the page given by the test, and ends as the real one does. */
const READING = `
const table = Bun.file("${TABLE}");
const differs = (await table.text()) !== process.env.PAGE;
if (differs) await Bun.write(table, process.env.PAGE ?? "");
console.log("what differs");
process.exit(Number(process.env.ENDS || (differs ? 1 : 0)));
`;
/** `gh`, standing in: each call is written down, and its own filter is applied to the list the test gives. */
const GH = `#!/bin/sh
echo "$1 $2" >> "$GH_CALLS"
if [ "$1 $2" = "pr create" ]; then exit "$CREATE_ENDS"; fi
while [ $# -gt 1 ]; do
  if [ "$1" = --jq ]; then printf '%s' "$PRS" | jq -r "$2"; fi
  shift
done
`;

interface Pull {
  state: "OPEN" | "CLOSED" | "MERGED";
  isCrossRepository: boolean;
  headRefOid: string;
}

const pull = (state: Pull["state"], more: Partial<Pull> = {}): Pull => ({
  state,
  isCrossRepository: false,
  headRefOid: "",
  ...more,
});

/** A repository with its remote, as the checkout of the workflow finds it, and the stand-ins. */
async function repository() {
  const root = mkdtempSync(join(tmpdir(), "menisk-prices-"));
  const [remote, bin, seed] = [join(root, "remote"), join(root, "bin"), join(root, "seed")];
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
    return { output: output.trim(), code };
  };
  const identity = ["-c", "user.name=a", "-c", "user.email=a@users.noreply.github.com"];
  /** A commit someone else makes on a branch of the remote. */
  const commit = async (branch: string, file: string, text: string) => {
    await run(seed, ["git", "fetch", "--quiet", remote, branch]);
    await run(seed, ["git", "switch", "--quiet", "--detach", "FETCH_HEAD"]);
    writeFileSync(join(seed, file), text);
    await run(seed, ["git", "add", "."]);
    await run(seed, ["git", ...identity, "commit", "--quiet", "-m", "theirs"]);
    await run(seed, ["git", "push", "--quiet", remote, `HEAD:${branch}`]);
  };

  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), GH);
  chmodSync(join(bin, "gh"), 0o755);
  for (const folder of ["scripts", "src/domain"])
    mkdirSync(join(seed, folder), { recursive: true });
  copyFileSync(join(import.meta.dir, "..", SCRIPT), join(seed, SCRIPT));
  writeFileSync(join(seed, "scripts/prices.ts"), READING);
  writeFileSync(join(seed, TABLE), "first\n");
  await run(root, ["git", "init", "--quiet", "--bare", "--initial-branch=main", remote]);
  await run(seed, ["git", "init", "--quiet", "--initial-branch=main"]);
  await run(seed, ["git", "add", "."]);
  await run(seed, ["git", ...identity, "commit", "--quiet", "-m", "start"]);
  await run(seed, ["git", "push", "--quiet", remote, "main"]);

  const shown = async (what: string[]) => (await run(remote, ["git", ...what])).output;
  const succeeds = async (what: string[]) => (await run(remote, ["git", ...what])).code === 0;
  let clones = 0;
  return {
    commit,
    /** One run of the workflow: a new clone, the page it reads, and what `gh` answers. */
    async day(given: {
      page: string;
      ends?: number;
      pulls?: Pull[];
      createEnds?: number;
      /** What happens to the remote after the clone and before the script. */
      meanwhile?: () => Promise<void>;
    }) {
      const clone = join(root, `clone-${++clones}`);
      await run(root, ["git", "clone", "--quiet", remote, clone]);
      await given.meanwhile?.();
      rmSync(env.GH_CALLS, { force: true });
      const { code } = await run(clone, ["sh", SCRIPT], {
        PAGE: given.page,
        ENDS: String(given.ends ?? ""),
        PRS: JSON.stringify(given.pulls ?? []),
        CREATE_ENDS: String(given.createEnds ?? 0),
      });
      return { code, gh: writtenLines(env.GH_CALLS) };
    },
    head: () => shown(["rev-parse", BRANCH]),
    table: () => shown(["show", `${BRANCH}:${TABLE}`]),
    file: (name: string) => shown(["show", `${BRANCH}:${name}`]),
    holds: (ancestor: string) => succeeds(["merge-base", "--is-ancestor", ancestor, BRANCH]),
    exists: () => succeeds(["rev-parse", "--verify", BRANCH]),
    remove: () => rmSync(root, { recursive: true }),
  };
}

type Repository = Awaited<ReturnType<typeof repository>>;
const [LIST, CREATE] = ["pr list", "pr create"];
const [FIRST, SECOND, THIRD] = ["first\n", "second\n", "third\n"];

async function withRepository(use: (repo: Repository) => Promise<void>) {
  const repo = await repository();
  try {
    await use(repo);
  } finally {
    repo.remove();
  }
}

test("a page that differs is proposed once, and each new reading goes on top of the same branch", () =>
  withRepository(async (repo) => {
    expect(await repo.day({ page: SECOND })).toEqual({ code: 0, gh: [LIST, CREATE] });
    const first = await repo.head();
    const pulls = [pull("OPEN", { headRefOid: first })];
    expect(await repo.day({ page: SECOND, pulls })).toEqual({ code: 0, gh: [LIST] });
    expect(await repo.head()).toBe(first);
    expect(await repo.day({ page: THIRD, pulls })).toEqual({ code: 0, gh: [LIST] });
    expect(await repo.table()).toBe(THIRD.trim());
    expect(await repo.head()).not.toBe(first);
    expect(await repo.holds(first)).toBe(true);
  }));

test("a page equal to the table proposes nothing", () =>
  withRepository(async (repo) => {
    expect(await repo.day({ page: FIRST })).toEqual({ code: 0, gh: [] });
    expect(await repo.exists()).toBe(false);
  }));

test("a page that went back takes the proposal back, and opens none", () =>
  withRepository(async (repo) => {
    await repo.day({ page: SECOND });
    expect(await repo.day({ page: FIRST })).toEqual({ code: 0, gh: [] });
    expect(await repo.table()).toBe(FIRST.trim());
  }));

test("a base that moved is taken only when it changed the table, which the page then writes over", () =>
  withRepository(async (repo) => {
    await repo.day({ page: SECOND });
    const first = await repo.head();
    await repo.commit("main", "other", "theirs\n");
    await repo.day({ page: SECOND });
    expect(await repo.head()).toBe(first);
    await repo.commit("main", TABLE, "by hand\n");
    expect((await repo.day({ page: SECOND })).code).toBe(0);
    expect(await repo.table()).toBe(SECOND.trim());
    expect(await repo.file("other")).toBe("theirs");
    expect(await repo.holds("main")).toBe(true);
    expect(await repo.holds(first)).toBe(true);
  }));

test("a commit pushed to the branch meanwhile is never forced over", () =>
  withRepository(async (repo) => {
    await repo.day({ page: SECOND });
    const meanwhile = () => repo.commit(BRANCH, "other", "theirs\n");
    expect((await repo.day({ page: THIRD, meanwhile })).code).not.toBe(0);
    expect(await repo.file("other")).toBe("theirs");
  }));

test("a pull request that could not be opened is asked again the next day", () =>
  withRepository(async (repo) => {
    expect((await repo.day({ page: SECOND, createEnds: 1 })).code).not.toBe(0);
    expect(await repo.day({ page: SECOND })).toEqual({ code: 0, gh: [LIST, CREATE] });
  }));

test("a pull request of a fork, from a branch of the same name, does not silence ours", () =>
  withRepository(async (repo) => {
    const pulls = [pull("OPEN", { isCrossRepository: true })];
    expect(await repo.day({ page: SECOND, pulls })).toEqual({ code: 0, gh: [LIST, CREATE] });
  }));

test("a pull request closed without merging keeps what it held refused, and nothing else", () =>
  withRepository(async (repo) => {
    await repo.day({ page: SECOND });
    const pulls = [pull("CLOSED", { headRefOid: await repo.head() })];
    expect(await repo.day({ page: SECOND, pulls })).toEqual({ code: 0, gh: [LIST] });
    expect(await repo.day({ page: THIRD, pulls })).toEqual({ code: 0, gh: [LIST, CREATE] });
  }));

test.each([
  { what: "a page that cannot be read", page: FIRST, ends: 2 },
  { what: "a table half written", page: "ha", ends: 2 },
  { what: "a script that failed with nothing written", page: FIRST, ends: 1 },
])("$what fails the run and proposes nothing", ({ what: _, ...reading }) =>
  withRepository(async (repo) => {
    const day = await repo.day(reading);
    expect(day.code).not.toBe(0);
    expect(day.gh).toEqual([]);
    expect(await repo.exists()).toBe(false);
  }),
);
