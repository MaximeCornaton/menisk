import { parseArgs } from "node:util";
import type { SessionFacts } from "../adapters/agents/agent.ts";
import { openSessions } from "../adapters/agents/index.ts";
import { folderIfThere } from "../adapters/folder.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { suspendThisProcess } from "../adapters/suspend.ts";
import { terminalModes } from "../adapters/terminal-modes.ts";
import { hookStates } from "../app/hook-state.ts";
import {
  lookForHolder,
  othersUnderPressure,
  type WithHolder,
  watchOthers,
} from "../app/memory-holder.ts";
import {
  memoryShares,
  type ReadView,
  type StatusView,
  seenView,
  settledView,
} from "../app/queue-status.ts";
import { refusalsOn } from "../app/refusals-on.ts";
import { groupBySession } from "../app/session-view.ts";
import { type StuckPrograms, stuckPrograms, watchStuckPrograms } from "../app/stuck-programs.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import type { RunEnding } from "../domain/exits.ts";
import type { Holder, OthersMemory } from "../domain/holder.ts";
import type { QueueReading } from "../domain/stored-queue.ts";
import { answer } from "./answer.ts";
import type { HelpEntry } from "./help-entry.ts";
import { hookedLine } from "./hooked-line.ts";
import { rulesFile } from "./machine-rules.ts";
import { say } from "./messages.ts";
import { modeHead } from "./mode.ts";
import { processActs } from "./process-acts.ts";
import { queueBlocks } from "./queue-blocks.ts";
import { queueReader, queueStore } from "./queue-file.ts";
import { unreadBlocks } from "./refusal-words.ts";
import { rulesNotice } from "./rules-notice.ts";
import { type Fit, type ScreenData, summaryLine, threadsDoc } from "./status-threads.ts";
import { stuckNotice } from "./stuck-notice.ts";
import { type Block, b, type Doc } from "./terminal/blocks.ts";
import { fitted, showLive } from "./terminal/screen.ts";
import type { Terminal } from "./terminal/terminal.ts";
import { newerThanThis, noticeOf, readNotice } from "./update-notice.ts";
import { shortageBlocks } from "./wait-reason-text.ts";

const STATUS_OPTIONS = {
  json: { type: "boolean", default: false },
  live: { type: "boolean", default: false },
} as const;

export const STATUS_HELP: HelpEntry = {
  name: "status",
  about: "What runs and what waits, in the order it will be served, printed once.",
  options: "--json  --live",
  reads: STATUS_OPTIONS,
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
    options: STATUS_OPTIONS,
  });
  // The queue is never made here: one that is there is opened for writing, once, which brings an
  // older one to the current schema before the screen reads it, and where there is none it is read as an empty one.
  const acts = await processActs("status");
  const { person } = terminal;
  // The screen sweeps nothing and makes no view here: it only looks, every second.
  const screen = values.live && terminal.interactive;
  const { latest, view } = await readQueue(acts, {
    person,
    // Asked before the queue file is opened: it takes seconds, and no act waits with it.
    others: screen ? undefined : await othersUnderPressure(),
  });
  // Read once: the screen looks every second, and these files change when a person changes them.
  const pages = await (person
    ? statusPages(latest, rulesFile(), refusalsOn(folderIfThere()).unread())
    : statusPages(undefined));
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
  const doc = pages.printed(view, names, {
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
export async function statusPages(
  latest: string | undefined,
  file = rulesFile(),
  unread: readonly string[] = [],
) {
  const rules = await rulesNotice(file);
  const notices = (stuck: StuckPrograms | undefined): Block[] => [
    ...(stuck ? [stuckNotice(stuck)] : []),
    ...(rules ? [rules] : []),
    ...unreadBlocks(unread),
    ...(latest ? [noticeOf(latest)] : []),
  ];
  return {
    rules,
    printed: (
      view: Shown,
      names: ReadonlyMap<number, string>,
      {
        stuck,
        holder,
        hooks,
      }: { stuck?: StuckPrograms | undefined; holder?: Holder | undefined; hooks?: Block } = {},
    ): Doc => [...statusDoc(view, names, holder), ...(hooks ? [hooks] : []), ...notices(stuck)],
    live: (data: ScreenData, shown?: Fit): Doc => threadsDoc(data, notices(data.stuck), shown),
  };
}

/**
 * What the write store of `status` finds: the upgrade of the queue, the version to tell of, and the view with its sweep
 * when the queue is printed, which is when `others` is given (the screen gives none and makes no view). The store is closed at the end, before
 * the screen opens its reader: a file has one connection in this process.
 */
async function readQueue(
  acts: Acts<RecordedName>,
  { person, others }: { person: boolean; others: OthersMemory | undefined },
): Promise<{ latest: string | undefined; view: WithHolder<ReadView> | undefined }> {
  const store = queueStore({ create: false });
  try {
    return await acts.run("status", async (act) => {
      // The one exclusive act `status` keeps: it brings the queue to the current schema and reads the update check.
      // The line is for a person: an agent reads status through a pipe and would take "menisk update" for an order.
      const notice = readNotice(store, act, person);
      const latest = await newerThanThis(store, act, notice);
      return { latest, view: others && lookForHolder(() => settledView(store, act), others) };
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
  others: () => OthersMemory,
): Promise<ScreenData> {
  const view = lookForHolder(() => acts.run("live", (act) => seenView(reader, act)), others());
  const sessions = groupBySession(view, await openSessions());
  return { view, sessions, stuck: stuck() };
}

async function live(
  terminal: Terminal,
  pages: Awaited<ReturnType<typeof statusPages>>,
  acts: Acts<RecordedName>,
): Promise<RunEnding> {
  const reader = queueReader("none");
  const others = watchOthers();
  try {
    // The first reading is made before the screen opens, so that it never shows nothing and its failure is plain.
    const { look: stuck } = watchStuckPrograms();
    let data = await lookAt(reader, acts, stuck, others.look);
    let failed = 0;
    const doc = (shown?: Fit) => pages.live(data, shown);
    return await showLive(
      {
        async look() {
          try {
            data = await lookAt(reader, acts, stuck, others.look);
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
    others.close();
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

/** What the printed page reads of a view: the queue, and the machine it is on. */
type Shown = Pick<StatusView, "hardware" | "status">;

export function statusDoc(
  { hardware, status }: Shown,
  names: ReadonlyMap<number, string>,
  holder?: Holder,
): Doc {
  const machine = { hardware, ...status };
  return [
    b.summary([summaryLine(status)]),
    ...modeHead(status),
    ...shortageBlocks(machine, holder),
    ...queueBlocks(status, machine, names),
    b.signs(),
  ];
}
