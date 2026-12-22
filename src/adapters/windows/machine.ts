import { BYTES_PER_GB, type Hardware } from "../../domain/machine.ts";
import type { Pressure } from "../../domain/queue.ts";
import { pressureOfRooms } from "../../domain/room.ts";
import { NoAnswer } from "../no-answer.ts";
import { coresOf, machineOf } from "./parse.ts";
import { coreRecords, performance } from "./win32.ts";

/** Memory in GB and physical cores, as Windows tells them. */
export function hardware(): Hardware {
  const { records, used } = coreRecords();
  const cores = coresOf(records, used);
  if (cores === 0) throw new NoAnswer("Windows does not tell its cores");
  return { memory: machineOf(performance()).memory / BYTES_PER_GB, cores };
}

/** The worst of the room in physical memory and the room in commit: either one full kills or refuses. */
export function pressure(): Pressure {
  const { physical, commit } = machineOf(performance());
  const worst = pressureOfRooms([], [physical, commit]);
  if (worst === undefined) throw new NoAnswer("Windows does not tell its memory");
  return worst;
}
