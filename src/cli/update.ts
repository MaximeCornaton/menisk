import { INSTALLER, isPlacedProgram } from "../adapters/installer.ts";
import { releaseOf } from "../adapters/release.ts";
import { latestVersion } from "../app/latest-release.ts";
import { succeeded } from "../domain/exit-codes.ts";
import type { RunEnding } from "../domain/exits.ts";
import { isNewer } from "../domain/version.ts";
import { answer } from "./answer.ts";
import { noArguments } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { b, type Doc } from "./terminal/blocks.ts";
import { forAgent, type Terminal } from "./terminal/terminal.ts";
import { versionNumber } from "./version.ts";

export const UPDATE_HELP: HelpEntry = {
  name: "update",
  about:
    "Brings this machine to the latest release, as the install line does, or says it is there already.",
};

const WAIT = 15_000;

/** What is said before the installer of the newer release prints its own lines. */
export const updatingDoc = (from: string, to: string): Doc => [
  b.summary([`Updating menisk from ${from} to ${to}.`]),
];

/** Asks which version is the latest, and only when it is newer hands the installer of that release to the shell. */
export async function update(args: string[], terminal: Terminal): Promise<RunEnding> {
  const say = (doc: Doc) => answer(terminal.render(doc));
  noArguments("update", args);
  if (!isPlacedProgram(INSTALLER, process.execPath)) {
    console.error(
      `menisk: ${forAgent(`this program (${process.execPath}) is not the one the installer manages (${INSTALLER.placed()}): update it the way you installed it.`)}`,
    );
    return "forThePerson";
  }
  const release = releaseOf(process.env);
  const latest = await latestVersion(release, WAIT);
  if (!isNewer(latest, versionNumber)) {
    await say(
      isNewer(versionNumber, latest)
        ? [
            b.summary([
              `menisk ${versionNumber} is ahead of the latest release (${latest}): nothing to update.`,
            ]),
          ]
        : [b.summary([`menisk ${versionNumber} is the latest version.`], "good")],
    );
    return "passed";
  }
  // Taken before the installer starts, which writes on the same output.
  await say(updatingDoc(versionNumber, latest));
  const ran = await INSTALLER.run(await release.file(INSTALLER.asset, WAIT));
  if (!succeeded(ran.status)) {
    console.error("menisk: the installer stopped: what it printed above says why.");
    return "forThePerson";
  }
  return "passed";
}
