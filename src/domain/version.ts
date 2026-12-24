/** A version as semver writes it: three numbers, then what comes before the release, if anything. */
export interface Version {
  core: [number, number, number];
  /** "rc.1" is ["rc", "1"]; none for a release. */
  pre: string[];
}

/** A number of a version has no leading zero; what comes before a release has numbers and words, dots between. */
const COUNT = "0|[1-9]\\d*";
/** A part of what tells a build. */
const WORD = "[0-9A-Za-z-]+";
const PRE = `(?:${COUNT}|\\d*[A-Za-z-][0-9A-Za-z-]*)`;
const SEMVER = new RegExp(
  `^v?(${COUNT})\\.(${COUNT})\\.(${COUNT})(?:-(${PRE}(?:\\.${PRE})*))?(?:\\+${WORD}(?:\\.${WORD})*)?$`,
);

/** A tag ("v0.3.0") or a version ("0.3.0"); undefined for anything else. */
export function parseVersion(text: string): Version | undefined {
  const found = SEMVER.exec(text.trim());
  if (!found) return undefined;
  const [major, minor, patch] = [found[1], found[2], found[3]].map(Number);
  const core: Version["core"] = [major ?? 0, minor ?? 0, patch ?? 0];
  if (!core.every(Number.isSafeInteger)) return undefined;
  return { core, pre: found[4]?.split(".") ?? [] };
}

/** The text of a version without its `v`: what is stored, shown and compared. */
export const plainVersion = (text: string): string | undefined =>
  parseVersion(text) ? text.trim().replace(/^v/, "") : undefined;

const NUMBER = /^\d+$/;

/** semver 2.0.0, section 11: negative when `a` comes before `b`. */
export function compareVersions(a: Version, b: Version): number {
  for (const [at, one] of a.core.entries()) {
    const other = b.core[at] ?? 0;
    if (one !== other) return one < other ? -1 : 1;
  }
  // A version with a pre-release comes before its release.
  if (a.pre.length === 0 || b.pre.length === 0) return b.pre.length - a.pre.length;
  for (const [at, one] of a.pre.entries()) {
    const other = b.pre[at];
    if (other === undefined) return 1;
    if (one === other) continue;
    const [numeric, otherNumeric] = [NUMBER.test(one), NUMBER.test(other)];
    if (numeric && otherNumeric) return Number(one) < Number(other) ? -1 : 1;
    if (numeric !== otherNumeric) return numeric ? -1 : 1;
    return one < other ? -1 : 1;
  }
  return a.pre.length === b.pre.length ? 0 : -1;
}

/** False when either is not a version: nobody is told to update because of a text that cannot be read. */
export function isNewer(latest: string, current: string): boolean {
  const [a, b] = [parseVersion(latest), parseVersion(current)];
  return a !== undefined && b !== undefined && compareVersions(a, b) > 0;
}
