import type { Pressure } from "./queue.ts";

/** A memory that is full to the point of killing is not told by waiting alone. */
const FULL_UNDER = 0.05;
const SHORT_UNDER = 0.1;

/** A memory of the machine, of a cgroup or of the commit of a system, and what is left of it before it kills or refuses. */
export interface Room {
  size: number;
  left: number;
}

/** Judged, not measured: critical under a twentieth left, warning under a tenth. */
export function pressureOfRoom({ size, left }: Room): Pressure {
  return left / size < FULL_UNDER ? "critical" : left / size < SHORT_UNDER ? "warning" : "normal";
}

/**
 * The worst of levels already told and of the rooms: one that is short is short, whatever the others say.
 * Undefined when a room has no size, which is a memory that was not told, never a calm one.
 */
export function pressureOfRooms(
  levels: readonly Pressure[],
  rooms: readonly Room[],
): Pressure | undefined {
  if (rooms.some(({ size }) => !(size > 0))) return undefined;
  return worstOf([...levels, ...rooms.map(pressureOfRoom)]);
}

const LEVELS: Pressure[] = ["critical", "warning"];

/** The worst of the levels told: one that is short is short, whatever the others say. */
export function worstOf(levels: readonly Pressure[]): Pressure {
  return LEVELS.find((level) => levels.includes(level)) ?? "normal";
}
