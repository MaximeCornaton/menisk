/**
 * What `menisk status` prints of the queue: its heading and the table of its jobs. A pure function of what it is told,
 * which declares what it reads of a job: the page of the site draws its queue window from it too.
 */
import { reservedBy, toldOf, type Used, usedTogether } from "../domain/memory.ts";
import { type Machine, roomOf } from "../domain/queue.ts";
import { type Block, b, type Column, type Inline, type Row, v } from "./terminal/blocks.ts";

/** What a line of the table says of any job. */
export interface ShownJob {
  session: number;
  folder: string;
  line: string;
  /** GB it is expected to need. */
  estimate: number;
}

export interface ShownQueue {
  /** `ran`: milliseconds since it started. */
  running: readonly (ShownJob & Used & { ran: number })[];
  /** In the order they are served. `waited`: milliseconds spent in the queue. */
  waiting: readonly (ShownJob & { waited: number; place: number; priority: boolean })[];
}

const TITLE = "Queue";

export const COLUMNS: readonly Column[] = [
  { head: "STATE", key: "state", of: "state" },
  { head: "TIME", key: "time", of: "duration" },
  { head: "MEMORY", key: "memory", of: "size", drop: 1 },
  { head: "PROJECT", key: "project", of: "folder", drop: 2 },
  { head: "SESSION", key: "session", of: "session", drop: 3 },
  { head: "COMMAND", key: "command", of: "command", flex: true },
];

/** The table has a row for each running job, then one for each that waits, in the order they are given. */
export function queueBlocks(
  { running, waiting }: ShownQueue,
  machine: Machine,
  names: ReadonlyMap<number, string>,
): Block[] {
  const { jobs } = machine.capacity;
  const room = roomOf(machine);
  // With no room at all a job starts only when none runs: neither a number of places nor a memory says more.
  const some = room > 0;
  if (running.length + waiting.length === 0) {
    const takes: Inline = some
      ? [`up to ${jobs} at once, `, v.size(room), " together"]
      : ["one job at a time"];
    return [b.section(TITLE, takes)];
  }
  // More may run than the machine takes: an older menisk on the same queue counts its own places.
  const atOnce =
    running.length > jobs
      ? `${running.length} running, ${jobs} at once`
      : `${running.length} of ${jobs} running`;
  const unknown = running.filter((job) => job.used === null).length;
  const session = (job: ShownJob) => v.session(job.session, names.get(job.session));
  const common = (job: ShownJob): Row => [v.folder(job.folder), session(job), v.command(job.line)];
  return [
    b.section(TITLE, [
      `${some ? atOnce : `${running.length} running`}, ${waiting.length} waiting, `,
      v.size(reservedBy(running)),
      " reserved",
      ...(some ? [" of ", v.size(room)] : []),
      ", ",
      v.used(usedTogether(running)),
      unknown > 0 ? ` used, ${unknown} unknown` : " used",
    ]),
    b.table(COLUMNS, [
      ...running.map((job) => {
        const told = toldOf(job);
        return [
          v.state("running"),
          v.duration(job.ran),
          told ? v.used(told) : v.unknown(),
          ...common(job),
        ];
      }),
      ...waiting.map((job) => [
        v.state(job.priority ? "priority" : "waiting", job.place),
        v.duration(job.waited),
        v.expected(job.estimate),
        ...common(job),
      ]),
    ]),
  ];
}
