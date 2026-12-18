import { type Release, ReleaseError } from "../adapters/release.ts";
import { plainVersion } from "../domain/version.ts";

/** The version the latest release carries, as a plain number ("0.3.0"); an error when it is not one. */
export async function latestVersion(release: Release, timeout: number): Promise<string> {
  const said = await release.latestVersion(timeout);
  const version = plainVersion(said);
  // What the release said is not echoed: it comes from the network.
  if (!version) throw new ReleaseError("the latest release names no version Menisk reads");
  return version;
}
