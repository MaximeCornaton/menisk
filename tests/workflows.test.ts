import { expect, test } from "bun:test";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isList, parseJson } from "../src/domain/json.ts";
import { jsonAt, stringAt } from "./support.ts";

const ROOT = join(import.meta.dir, "..");
/** The second of the two lists of machines that check.yml chooses from: all but a pull request run on it. */
const ALL_MACHINES = /\|\|\s*'(\[[^']*\])'/;
/** An action held to a commit. */
const PINNED = /\buses:\s*[^\s@]+@[0-9a-f]{40}/;
/** What a command installs: all that follows its options, up to the next command. */
const INSTALLED = /apt-get install(?: -\S+)* ([^&|>'\n]+)/g;

const workflowText = (name: string) =>
  readFileSync(join(ROOT, ".github", "workflows", name), "utf8");
const workflow = (name: string) => Bun.YAML.parse(workflowText(name));

/** A list at a path of a workflow. */
function listIn(name: string, ...path: string[]): readonly unknown[] {
  const list = jsonAt(workflow(name), ...path);
  if (!isList(list)) throw new Error(`${name} has no list at ${path.join(".")}`);
  return list;
}

/** Every file of the repository, committed or about to be. */
function filesOfRepository(): string[] {
  const listed = Bun.spawnSync(
    ["git", "-C", ROOT, "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { stderr: "inherit" },
  );
  return listed.stdout
    .toString()
    .split("\0")
    .filter((file) => file !== "" && existsSync(join(ROOT, file)));
}

// An action pinned where nobody proposes the newer ones goes stale in silence.
test("Dependabot reads every folder that pins an action", () => {
  const dependabot = Bun.YAML.parse(readFileSync(join(ROOT, ".github", "dependabot.yml"), "utf8"));
  const read = jsonAt(dependabot, "updates", 0, "directories");
  if (!isList(read)) throw new Error("dependabot.yml names no directory");
  const pinning = filesOfRepository()
    .filter((file) => file.endsWith(".yml") && PINNED.test(readFileSync(join(ROOT, file), "utf8")))
    // The workflows are what Dependabot means by the root.
    .map((file) => (file.startsWith(".github/workflows/") ? "/" : `/${dirname(file)}`));
  expect(pinning).toContain("/.github/actions/setup-bun");
  const missed = pinning.filter(
    (folder) => !read.some((pattern) => new Bun.Glob(String(pattern)).match(folder)),
  );
  expect(missed).toEqual([]);
});

test("a release is built on the machines the check before it runs on", () => {
  const chosen = stringAt(workflow("check.yml"), "jobs", "check", "strategy", "matrix", "machine");
  const checked = parseJson(ALL_MACHINES.exec(chosen)?.[1] ?? "");
  const built = listIn("release.yml", "jobs", "build", "strategy", "matrix", "include");
  expect<unknown>(built.map((one) => stringAt(one, "machine"))).toEqual(checked);
});

// `:?` stops the job when the list is empty or gone: apt-get would install nothing and pass.
test("every Linux of the check is given the same packages", () => {
  const installs = [...workflowText("check.yml").matchAll(INSTALLED)].map(([, what]) =>
    what?.trim(),
  );
  expect(installs.length).toBeGreaterThan(1);
  expect(new Set(installs)).toEqual(new Set([`\${TEST_PACKAGES:?}`]));
});

/** What says whether a change of a file publishes the site anew. */
const siteWatches = () => {
  const globs = listIn("site.yml", "on", "push", "paths").map((path) => new Bun.Glob(String(path)));
  return (file: string) => globs.some((glob) => glob.match(file));
};

// Nothing the build reads says these: the versions it installs, and the steps that run it.
test("the site is published anew when what builds it changes", () => {
  const actions = [...workflowText("site.yml").matchAll(/\buses: \.\/(\S+)/g)].map(
    ([, folder]) => `${folder}/action.yml`,
  );
  expect(actions.length).toBeGreaterThan(0);
  const builds = ["bun.lock", ".bun-version", ".github/workflows/site.yml", ...actions];
  const watched = siteWatches();
  expect(builds.filter((file) => !existsSync(join(ROOT, file)) || !watched(file))).toEqual([]);
});

// The build is given nothing but what the workflow watches, and the packages: a file it reads that the list misses is
// a file whose change would leave the published site as it was.
test("the site is published anew when any file its build reads changes", () => {
  const watched = siteWatches();
  const folder = mkdtempSync(join(tmpdir(), "menisk-site-"));
  try {
    for (const file of filesOfRepository().filter(watched)) {
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      copyFileSync(join(ROOT, file), join(folder, file));
    }
    symlinkSync(join(ROOT, "node_modules"), join(folder, "node_modules"));
    const build = Bun.spawnSync([process.execPath, "site/build.ts"], { cwd: folder });
    expect(build.exitCode, build.stderr.toString()).toBe(0);
  } finally {
    rmSync(folder, { recursive: true });
  }
});
