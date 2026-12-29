import { parseArgs } from "node:util";
import type { SessionFacts } from "../adapters/agents/agent.ts";
import { openSessions } from "../adapters/agents/index.ts";
import { folderIfThere } from "../adapters/folder.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { openReading, type QueueReading, QueueStore } from "../adapters/queue-store.ts";
import { suspendThisProcess } from "../adapters/suspend.ts";
import { terminalModes } from "../adapters/terminal-modes.ts";
import { hookStates } from "../app/hook-state.ts";
import { lookForHolder } from "../app/memory-holder.ts";
import {
  type JobStatus,
  type LaneStatus,
  memoryShares,
  type QueueStatus,
  type ReadView,
  reservedBy,
  seenView,
  settledView,
  toldOf,
  usedTogether,
} from "../app/queue-status.ts";
import { refusalsOn } from "../app/refusals-on.ts";
import { groupBySession } from "../app/session-view.ts";
import { type StuckPrograms, stuckPrograms, watchStuckPrograms } from "../app/stuck-programs.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import type { RunEnding } from "../domain/exits.ts";
import type { Holder } from "../domain/holder.ts";
import { jobsAtOnce, type Machine } from "../domain/queue.ts";
import { answer } from "./answer.ts";
import type { HelpEntry } from "./help-entry.ts";
import { hookedLine } from "./hooked-line.ts";
import { rulesFile, rulesNotice } from "./machine-rules.ts";
import { meniskFile } from "./menisk-file.ts";
import { say } from "./messages.ts";
import { modeHead } from "./mode.ts";
import { processActs, processConnections } from "./process-acts.ts";
import { unreadBlocks } from "./refusal-words.ts";
import { type Fit, type ScreenData, summaryLine, threadsDoc } from "./status-threads.ts";
import { stuckNotice } from "./stuck-notice.ts";
import { type Block, b, type Column, type Doc, type Row, v } from "./terminal/blocks.ts";
import { fitted, showLive } from "./terminal/screen.ts";
import type { Terminal } from "./terminal/terminal.ts";
import { newerThanThis, noticeOf, readNotice } from "./update-notice.ts";
import { shortageBlocks } from "./wait-reason-text.ts";

export const STATUS_HELP: HelpEntry = {
  name: "status",
  about: "What runs and what waits, in the order it will be served, printed once.",
  options: "--json  --live",
};

/** How often the live screen reads the queue again. */
export const EVERY = 1000;
/** The lines under the picture: a blank one and the way out. */
const FOOTER = 2;
/** Readings in a row that got no answer (a writer keeps the queue for longer than a reading waits, or the file moved) that the screen waits out. */
export const PATIENCE = 5;

export async function status(args: string[], terminal: Terminal): Promise<RunEnding> {
  const { values } = parseArgs({
    args,
    options: {
      json: { type: "boolean", default: false },
      live: { type: "boolean", default: false },
    },
  });
  // The queue is never made here: one that is there is opened for writing, once, which brings an
  // older one to the current schema before the screen reads it, and where there is none it is read as an empty one.
  const acts = await processActs("status");
  const { person } = terminal;
  const { latest, view } = await readQueue(acts, {
    person,
    // The screen sweeps nothing: it only looks, every second.
    sweep: !(values.live && terminal.interactive),
  });
  // Read once: the screen looks every second, and these files change when a person changes them.
  const pages = person
    ? statusPages(latest, rulesFile(), refusalsOn(folderIfThere()).unread())
    : statusPages(undefined);
  if (!view) return await live(terminal, pages, acts);
  // Asked for and not possible: said once, on the channel that is not the answer.
  if (values.live)
    await say("--live needs a terminal for both input and output, and not --json. Printed once.");
  const { holder } = view;
  const names = person ? namesOf(await openSessions()) : new Map<number, string>();
  const stuck = person || values.json ? await stuckPrograms() : undefined;
  const hooks = hookStates();
  const json = {
    ...view.status,
    agents: hooks,
    stuck: stuck ?? null,
    holder: holder ?? null,
    notice: pages.rules ? terminal.render([pages.rules]) : undefined,
    newerVersion: latest ?? null,
  };
  const doc = pages.printed(view.status, names, {
    stuck: person ? stuck : undefined,
    holder,
    hooks: hookedLine(hooks, person),
  });
  await answer(terminal.print({ doc, json }));
  return "passed";
}

/**
 * The whole of what `status` shows, printed or live: the queue, then what a person must know of the rules in `file`
 * and of a `latest` version. Programs that are stuck come first of these: they are why the memory is short.
 * The printed page says which agents are hooked, under the queue; the live screen does not read their files.
 */
export function statusPages(
  latest: string | undefined,
  file = rulesFile(),
  unread: readonly string[] = [],
) {
  const rules = rulesNotice(file);
  const notices = (stuck: StuckPrograms | undefined): Block[] => [
    ...(stuck ? [stuckNotice(stuck)] : []),
    ...(rules ? [rules] : []),
    ...unreadBlocks(unread),
    ...(latest ? [noticeOf(latest)] : []),
  ];
  return {
    rules,
    printed: (
      status: QueueStatus,
      names: ReadonlyMap<number, string>,
      {
        stuck,
        holder,
        hooks,
      }: { stuck?: StuckPrograms | undefined; holder?: Holder | undefined; hooks?: Block } = {},
    ): Doc => [...statusDoc(status, names, holder), ...(hooks ? [hooks] : []), ...notices(stuck)],
    live: (data: ScreenData, shown?: Fit): Doc => threadsDoc(data, notices(data.stuck), shown),
  };
}

/**
 * What the write store of `status` finds: the upgrade of the queue, the version to tell of, and the view with its sweep
 * when the queue is printed (the screen makes none, so `view` is undefined). The store is closed at the end, before
 * the screen opens its reader: a file has one connection in this process.
 */
async function readQueue(
  acts: Acts<RecordedName>,
  { person, sweep }: { person: boolean; sweep: boolean },
): Promise<{ latest: string | undefined; view: (ReadView & { holder?: Holder }) | undefined }> {
  const store = new QueueStore(meniskFile("queue.db"), processConnections, { create: false });
  try {
    return await acts.run("status", async (act) => {
      // The one exclusive act `status` keeps: it brings the queue to the current schema and reads the update check.
      // The line is for a person: an agent reads status through a pipe and would take "menisk update" for an order.
      const notice = readNotice(store, act, person);
      const latest = await newerThanThis(store, act, notice);
      return { latest, view: sweep ? lookForHolder(() => settledView(store, act)) : undefined };
    });
  } finally {
    store.close();
  }
}

/** The names the agents give their sessions, by pid. */
function namesOf(open: ReadonlyMap<number, SessionFacts>): Map<number, string> {
  return new Map([...open].flatMap(([pid, { name }]) => (name ? [[pid, name] as const] : [])));
}

/** One reading of the queue and of the agents, for the screen. */
async function lookAt(
  reader: QueueReading,
  acts: Acts<RecordedName>,
  stuck: () => StuckPrograms | undefined,
): Promise<ScreenData> {
  const view = lookForHolder(() => acts.run("live", (act) => seenView(reader, act)));
  const sessions = groupBySession(view, await openSessions());
  return { view, sessions, stuck: stuck(), holder: view.holder };
}

async function live(
  terminal: Terminal,
  pages: ReturnType<typeof statusPages>,
  acts: Acts<RecordedName>,
): Promise<RunEnding> {
  const reader = openReading(meniskFile("queue.db"), processConnections, "none");
  try {
    // The first reading is made before the screen opens, so that it never shows nothing and its failure is plain.
    const { look: stuck } = watchStuckPrograms();
    let data = await lookAt(reader, acts, stuck);
    let failed = 0;
    const doc = (shown?: Fit) => pages.live(data, shown);
    return await showLive(
      {
        async look() {
          try {
            data = await lookAt(reader, acts, stuck);
            failed = 0;
          } catch (error) {
            if (!(error instanceof NoAnswer) || ++failed >= PATIENCE) throw error;
          }
        },
        lines: (columns, rows) => {
          const at = terminal.resized(columns);
          const draw = (shown: Fit) => at.render(doc(shown)).split("\n");
          const room = rows - FOOTER;
          // The most of a count that fits above the footer: the others are counted, not cut in the middle.
          const most = (limit: number, fitsWith: (count: number) => boolean) => {
            let [fits, over] = [0, limit + 1];
            while (over - fits > 1) {
              const middle = Math.floor((fits + over) / 2);
              if (fitsWith(middle)) fits = middle;
              else over = middle;
            }
            return fits;
          };
          // The key of the bar keeps the lines that fit with one session, so that it never hides them all; the sessions fill the rest.
          const jobs = most(
            memoryShares(data.view.status).jobs.length,
            (count) =>
              draw({ sessions: Math.min(1, data.sessions.length), jobs: count }).length <= room,
          );
          const sessions = most(
            data.sessions.length,
            (count) => draw({ sessions: count, jobs }).length <= room,
          );
          return liveLines(at, draw({ sessions, jobs }), rows);
        },
        last: () => terminal.render(doc()),
      },
      { every: EVERY, modes: terminalModes, suspend: suspendThisProcess },
    );
  } finally {
    reader.close();
  }
}

/**
 * The lines of the live screen in a window `rows` high, around the lines of its picture: what does not fit is cut
 * and counted, and the way out stands under it. With no `rows`, all of it.
 */
export const liveLines = (
  at: Terminal,
  picture: readonly string[],
  rows = Number.POSITIVE_INFINITY,
): string[] =>
  fitted(picture, at.render([b.note(["q to leave"])]), rows, (hidden) =>
    at.render([b.note([`${hidden} more ${hidden === 1 ? "line" : "lines"} hidden`])]),
  );

const LANE_TITLE = { small: "Small jobs", large: "Large jobs" };

export const COLUMNS: readonly Column[] = [
  { head: "STATE", key: "state", of: "state" },
  { head: "TIME", key: "time", of: "duration" },
  { head: "MEMORY", key: "memory", of: "size", drop: 1 },
  { head: "PROJECT", key: "project", of: "folder", drop: 2 },
  { head: "SESSION", key: "session", of: "session", drop: 3 },
  { head: "COMMAND", key: "command", of: "command", flex: true },
];

export function statusDoc(
  { capacity, pressure, mode, lanes }: QueueStatus,
  names: ReadonlyMap<number, string>,
  holder?: Holder,
): Doc {
  return [
    b.summary([summaryLine(lanes)]),
    ...modeHead({ capacity, mode }),
    ...shortageBlocks(pressure, holder),
    ...lanes.flatMap((lane) => laneBlocks(lane, { capacity, pressure }, names)),
    b.signs(),
  ];
}

function laneBlocks(
  lane: LaneStatus,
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
  const session = (job: JobStatus) => v.session(job.session, names.get(job.session));
  const common = (job: JobStatus): Row => [v.folder(job.folder), session(job), v.command(job.line)];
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
