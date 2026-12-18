import { INSTALLER, isPlacedProgram } from "../adapters/installer.ts";
import { releaseOf } from "../adapters/release.ts";
import { latestVersion } from "../app/latest-release.ts";
import { isNewer } from "../domain/version.ts";
import { noArguments } from "./arguments.ts";
import { versionNumber } from "./version.ts";

export const UPDATE_HELP = `menisk update
  Brings this machine to the latest release, as the install line does, or says it is there already.`;

const WAIT = 15_000;

/** Asks which version is the latest, and only when it is newer hands the installer of that release to the shell. */
export async function update(args: string[]): Promise<number> {
  noArguments("update", args);
  if (!isPlacedProgram(INSTALLER, process.execPath)) {
    console.error(
      `menisk: this program (${process.execPath}) is not the one the installer manages (${INSTALLER.placed()}): update it the way you installed it.`,
    );
    return 1;
  }
  const release = releaseOf(process.env);
  const latest = await latestVersion(release, WAIT);
  if (!isNewer(latest, versionNumber)) {
    console.log(
      isNewer(versionNumber, latest)
        ? `menisk ${versionNumber} is ahead of the latest release (${latest}): nothing to update.`
        : `menisk ${versionNumber} is the latest version.`,
    );
    return 0;
  }
  console.log(`Updating menisk: ${versionNumber} -> ${latest}`);
  const code = await INSTALLER.run(await release.file(INSTALLER.asset, WAIT));
  if (code !== 0) console.error("menisk: the installer stopped: what it printed above says why.");
  return code === 0 ? 0 : 1;
}
