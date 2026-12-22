import { version } from "../package.json";
import { PATIENCE } from "../src/domain/end-of-place.ts";
import { isList, isObject } from "../src/domain/json.ts";
import { present } from "../src/domain/present.ts";
import { MINUTE } from "../src/domain/rule.ts";

/** The pid and start of a `menisk run` that is gone: no process has them. */
export const GONE_RUN = { pid: 2_147_483_000, born: "not any process" };

/** The command of a job whose run is `GONE_RUN`: no process has it either. */
export const GONE_COMMAND = { pid: GONE_RUN.pid + 1, born: "not any command" };

/** A job of `LEFT_LIMIT_MINUTES` whose run is `GONE_RUN`, started `startedAgo` milliseconds before `now`. */
export const leftJob = (startedAgo: number, now = Date.now()) => ({
  ...GONE_RUN,
  session: 1,
  class: "tests",
  task: "left",
  line: "sleep 99",
  folder: "/",
  content: null,
  priority: false,
  defaultCost: 1,
  givenCost: null,
  timeout: LEFT_LIMIT_MINUTES,
  queuedAt: now - startedAgo,
});

/** The limit, in minutes, of the jobs that tests leave behind. */
export const LEFT_LIMIT_MINUTES = 1;
/** Past the last wait by more than a clock reading can undo. */
const MARGIN = 5_000;
/** How long ago a job of that limit started when its place is free by the sweep's rule, and its command lives. */
export const PLACE_FREED_AGO = LEFT_LIMIT_MINUTES * MINUTE + PATIENCE.lastWait + MARGIN;
/** How long ago it started when its limit has passed and its place is not free yet. */
export const OVER_ITS_LIMIT_AGO = LEFT_LIMIT_MINUTES * MINUTE + MARGIN;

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
