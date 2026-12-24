// Fails when a change touches a released section of the changelog: `bun scripts/changelog-kept.ts <commit before>`.
// Not part of the program.
import { CHANGELOG, releasesTouched } from "./changelog.ts";

const [before = ""] = process.argv.slice(2);
const old = Bun.spawnSync(["git", "show", `${before}:${CHANGELOG}`]);
if (!old.success) throw new Error(old.stderr.toString());
const touched = releasesTouched(old.stdout.toString(), await Bun.file(CHANGELOG).text());
if (touched.length > 0) {
  console.error(
    `${CHANGELOG}: ${touched.join(", ")} is released. A new note goes under "## Unreleased".`,
  );
  process.exit(1);
}
