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
import { isList } from "../src/domain/json.ts";
import { jsonAt } from "./support.ts";

const ROOT = join(import.meta.dir, "..");
const WORKFLOW = ".github/workflows/site.yml";

/** The paths whose change publishes the site anew. */
function watched(): string[] {
  const workflow = Bun.YAML.parse(readFileSync(join(ROOT, WORKFLOW), "utf8"));
  const paths = jsonAt(workflow, "on", "push", "paths");
  if (!isList(paths)) throw new Error(`${WORKFLOW} names no path`);
  return paths.map(String);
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

// The build is given nothing but what the workflow watches, and the packages: a file it reads that the list misses is
// a file whose change would leave the published site as it was.
test("the site is published anew when any file its build reads changes", () => {
  const globs = watched().map((path) => new Bun.Glob(path));
  const folder = mkdtempSync(join(tmpdir(), "menisk-site-"));
  try {
    for (const file of filesOfRepository().filter((file) =>
      globs.some((glob) => glob.match(file)),
    )) {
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
