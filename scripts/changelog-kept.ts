// Fails when the changelog no longer says what each tag published: `bun scripts/changelog-kept.ts`, with the tags there.
// Not part of the program.
import { CHANGELOG, refuseRewritten } from "./changelog.ts";
import { Refusal, refusing } from "./refusal.ts";

/** What git answers. Every question asked here has an answer: nothing must not read as "nothing to keep". */
function git(...asked: string[]): string {
  const { success, stdout, stderr } = Bun.spawnSync(["git", ...asked]);
  const answer = stdout.toString();
  if (!success || answer === "")
    throw new Refusal(`git ${asked.join(" ")}: ${stderr.toString() || "no answer"}`);
  return answer;
}

await refusing(async () => {
  // Those this commit comes after: a branch made before a release does not hold its notes. A checkout without its
  // tags is refused here: it would find nothing to compare, and pass.
  const tags = git("tag", "--merged", "HEAD", "--list", "v*").trimEnd().split("\n");
  // The first version had no changelog yet.
  const telling = tags.filter((tag) =>
    git("ls-tree", "--name-only", tag).split("\n").includes(CHANGELOG),
  );
  refuseRewritten(
    new Map(telling.map((tag) => [tag, git("show", `${tag}:${CHANGELOG}`)])),
    await Bun.file(CHANGELOG).text(),
  );
});
