import { version } from "../package.json";
import { isObject } from "../src/domain/json.ts";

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
  const [major, minor] = version.split(".").map(Number);
  return `${present(major, "major version")}.${present(minor, "minor version") + count}.0`;
}

/** The objects of a parsed JSON list; whatever else it holds is left out. */
export const jsonObjects = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isObject) : [];

/** What a parsed JSON holds at a path of keys and indexes: unknown until a test narrows it, undefined where there is nothing. */
export function jsonAt(value: unknown, ...path: (string | number)[]): unknown {
  let here = value;
  for (const step of path) {
    if (typeof step === "number") here = Array.isArray(here) ? here[step] : undefined;
    else here = isObject(here) ? here[step] : undefined;
  }
  return here;
}

/** The text at a path of a parsed JSON; a JSON that holds another thing there is not the one a test expects. */
export function stringAt(value: unknown, ...path: (string | number)[]): string {
  const found = jsonAt(value, ...path);
  if (typeof found !== "string") throw new Error(`there is no text at ${path.join(".")}`);
  return found;
}

/** The keys of the object at a path of a parsed JSON, in order; none where there is no object. */
export function keysAt(value: unknown, ...path: (string | number)[]): string[] {
  const found = jsonAt(value, ...path);
  return isObject(found) ? Object.keys(found) : [];
}
