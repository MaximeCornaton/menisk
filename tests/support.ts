import { version } from "../package.json";

/** A value that must be there: a test that reads what is not, is wrong, and says so, where a cast would not. */
export function present<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`there is no ${what}`);
  return value;
}

/** The item of a list at an index. */
export const at = <T>(list: readonly T[], index: number): T =>
  present(list[index], `item ${index} in a list of ${list.length}`);

/** The version `count` minors after the one of this program, whatever it is. */
export function minorsAfterThisOne(count: number): string {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return `${major}.${minor + count}.0`;
}
