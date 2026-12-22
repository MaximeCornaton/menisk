import { version } from "../package.json";
import { isList, isObject } from "../src/domain/json.ts";
import { present } from "../src/domain/present.ts";

/** The item of a list at an index. */
export const at = <T>(list: readonly T[], index: number): T =>
  present(list[index], `item ${index} in a list of ${list.length}`);

/** The version `count` minors after the one of this program, whatever it is. */
export function minorsAfterThisOne(count: number): string {
  const [major, minor] = version.split(".").map(Number);
  return `${present(major, "major version")}.${present(minor, "minor version") + count}.0`;
}

/** The objects of a parsed JSON list: a JSON that holds anything else there is not the one a test expects. */
export function jsonObjects(value: unknown): Record<string, unknown>[] {
  if (!isList(value) || !value.every(isObject)) throw new Error("there is no list of objects");
  return value;
}

/** What a parsed JSON holds at a path of keys and indexes: unknown until a test narrows it, undefined where there is nothing. */
export function jsonAt(value: unknown, ...path: (string | number)[]): unknown {
  let here = value;
  for (const step of path) {
    if (typeof step === "number") here = isList(here) ? here[step] : undefined;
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
