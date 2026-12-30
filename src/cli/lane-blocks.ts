/**
 * What `menisk status` prints of one lane: its heading and the table of its jobs. A pure function of what it is told,
 * which declares what it reads of a job: the page of the site draws its queue window from it too.
 */
import { reservedBy, toldOf, type Used, usedTogether } from "../domain/memory.ts";
import { jobsAtOnce, type Lane, type Machine } from "../domain/queue.ts";
import { type Block, b, type Column, type Row, v } from "./terminal/blocks.ts";

/** What a line of the table says of any job. */
export interface ShownJob {
  session: number;
  folder: string;
  line: string;
  /** GB it is expected to need. */
  estimate: number;
}

export interface ShownLane {
  lane: Lane;
  /** `ran`: milliseconds since it started. */
  running: readonly (ShownJob & Used & { ran: number })[];
  /** In the order the lane serves them. `waited`: milliseconds spent in the queue. */
  waiting: readonly (ShownJob & { waited: number; place: number; priority: boolean })[];
}

const LANE_TITLE = { small: "Small jobs", large: "Large jobs" };

export const COLUMNS: readonly Column[] = [
  { head: "STATE", key: "state", of: "state" },
  { head: "TIME", key: "time", of: "duration" },
  { head: "MEMORY", key: "memory", of: "size", drop: 1 },
  { head: "PROJECT", key: "project", of: "folder", drop: 2 },
  { head: "SESSION", key: "session", of: "session", drop: 3 },
  { head: "COMMAND", key: "command", of: "command", flex: true },
];

/** The table has a row for each running job, then one for each that waits, in the order they are given. */
export function laneBlocks(
  lane: ShownLane,
  machine: Machine,
  names: ReadonlyMap<number, string>,
): Block[] {
  const title = LANE_TITLE[lane.lane];
  const limit = machine.capacity[lane.lane];
  const jobs = jobsAtOnce(lane.lane, machine);
  if (lane.running.length + lane.waiting.length === 0) {
    return [b.section(title, [`up to ${jobs} at once, `, v.size(limit.memory), " together"])];
  }
  // More may run than the machine takes now: they started before it ran short, and are not stopped.
  const running =
    lane.running.length > jobs
      ? `${lane.running.length} running, ${jobs} at once now`
      : `${lane.running.length} of ${jobs} running`;
  const unknown = lane.running.filter((job) => job.used === null).length;
  const session = (job: ShownJob) => v.session(job.session, names.get(job.session));
  const common = (job: ShownJob): Row => [v.folder(job.folder), session(job), v.command(job.line)];
  return [
    b.section(title, [
      `${running}, ${lane.waiting.length} waiting, `,
      v.size(reservedBy(lane.running)),
      " reserved of ",
      v.size(limit.memory),
      ", ",
      v.used(usedTogether(lane.running)),
      unknown > 0 ? ` used, ${unknown} unknown` : " used",
    ]),
    b.table(COLUMNS, [
      ...lane.running.map((job) => {
        const told = toldOf(job);
        return [
          v.state("running"),
          v.duration(job.ran),
          told ? v.used(told) : v.unknown(),
          ...common(job),
        ];
      }),
      ...lane.waiting.map((job) => [
        v.state(job.priority ? "priority" : "waiting", job.place),
        v.duration(job.waited),
        v.expected(job.estimate),
        ...common(job),
      ]),
    ]),
  ];
}
