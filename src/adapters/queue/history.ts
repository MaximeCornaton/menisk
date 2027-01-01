import type { Span } from "../../domain/awake.ts";
import { type Finished, HISTORY_LIFE, medianOf, USUAL_RUNS } from "../../domain/history.ts";
import type { Strain } from "../../domain/memory-watch.ts";
import { recentWindow, type Window } from "../../domain/retention.ts";
import type { FinishedStep, HistoryBook, HistoryReading } from "../../domain/stored-queue.ts";
import { type Handle, runEach } from "../connections.ts";
import {
  ANNEX_TABLES,
  addLate,
  type Db,
  HISTORY,
  HISTORY_LATE,
  isMade,
  LANE_IN_STORE,
  PROCESSOR,
  readableColumns,
  recentSql,
  removeStale,
  SESSION,
  START,
  STRAIN,
  UNREAD,
} from "./queue-schema.ts";

/** A row of history as the table gives it: both clocks of each time, to be read through `duration`. */
interface TimedRow extends Omit<Finished, "waited" | "ran"> {
  waited: number;
  waitedAwake: number | null;
  ran: number | null;
  ranAwake: number | null;
}

type StepRow = Omit<FinishedStep, "ran"> & { ran: number | null; ranAwake: number | null };

/**
 * The median of the last passes of a task among the recent rows, on each clock on its own: the calendar one is known
 * whenever a pass ran, the awake one only from the passes that read it. Null when no recent pass ran.
 */
function usualRun(db: Handle, task: string, { since, until }: Window): Span | null {
  const times = db
    .query<{ ran: number; ranAwake: number | null }, [string, number, number, number]>(
      `select ran, ran_awake as ranAwake from history
       where task = ?1 and outcome = 'passed' and ran is not null and ${recentSql("at", "?2", "?3")}
       order by id desc limit ?4`,
    )
    .all(task, since, until, USUAL_RUNS);
  const wall = medianOf(times.map(({ ran }) => ran));
  const awake = medianOf(times.flatMap(({ ranAwake }) => (ranAwake === null ? [] : [ranAwake])));
  return wall === null ? null : { wall, awake };
}

function rememberStrain(db: Handle, id: number | bigint, { above, pressureAtPeak }: Strain): void {
  STRAIN.write(db, id, { above, pressure: pressureAtPeak ?? null });
}

export function historyReading(db: Db): HistoryReading {
  return {
    finishedIn({ since, until }) {
      if (!isMade(db(), "history")) return [];
      const [waitedAwake = UNREAD, ranAwake = UNREAD] = readableColumns(db(), HISTORY_LATE);
      return db()
        .query<TimedRow, [number, number]>(
          `select class, outcome, waited, ${waitedAwake} as waitedAwake, ran, ${ranAwake} as ranAwake,
             peak, estimate from history where ${recentSql("at", "?1", "?2")}`,
        )
        .all(since, until)
        .map(({ waited, waitedAwake: awake, ran, ranAwake: ranned, ...row }) => ({
          ...row,
          waited: { wall: waited, awake },
          ran: ran === null ? null : { wall: ran, awake: ranned },
        }));
    },
    finishedSteps({ since, until }, most) {
      const steps = new Map<number, FinishedStep[]>();
      // History is made by the first job that ends, and a read makes no table.
      if (!isMade(db(), SESSION.table)) return steps;
      const [, ranAwake = UNREAD] = readableColumns(db(), HISTORY_LATE);
      // The sessions of the rows from the first one of the window on, then for each the newest `most` of its own,
      // newest first: the index of `history_session` ends each walk after `most` rows, so no step is numbered to
      // be left out, and none is joined to find who it belongs to. That first id bounds both, so that neither walks
      // what is older. A `+` keeps SQLite from walking a table or an index whole, in the order of the column, to
      // spare itself a search or a sort.
      const first =
        db()
          .query<{ first: number | null }, [number, number]>(
            `select min(+id) as first from history where ${recentSql("at", "?1", "?2")}`,
          )
          .get(since, until)?.first ?? null;
      // An empty window: no session has a step, and none is listed to find that out.
      if (first === null) return steps;
      const sessions = db()
        .query<{ session: number }, [number]>(
          `select distinct +session as session from ${SESSION.table} where id >= ?`,
        )
        .all(first);
      const newest = db().query<StepRow, [number, number, number, number, number]>(
        `select h.class, h.outcome, h.ran, ${ranAwake} as ranAwake, h.at
         from ${SESSION.table} s join history h on h.id = s.id
         where s.session = ?1 and s.id >= ?2 and h.outcome != 'kept' and ${recentSql("h.at", "?3", "?4")}
         order by s.id desc limit ?5`,
      );
      for (const { session } of sessions) {
        const own = newest
          .all(session, first, since, until, most)
          .map(({ ran, ranAwake: awake, ...step }) => ({
            ...step,
            ran: ran === null ? null : { wall: ran, awake },
          }));
        if (own.length > 0) steps.set(session, own);
      }
      return steps;
    },
  };
}

export function historyStore(db: Db): HistoryBook {
  return {
    ...historyReading(db),
    remember(job, now) {
      runEach(db(), HISTORY);
      addLate(db(), HISTORY_LATE);
      const {
        session,
        strain,
        pressureAtStart,
        processor,
        waited,
        ran: lived,
        task,
        ...finished
      } = job;
      const recent = recentWindow(HISTORY_LIFE, now);
      const ran = job.outcome === "kept" ? usualRun(db(), task.text, recent) : lived;
      const { lastInsertRowid } = db()
        .query(
          `insert into history
             (at, task, class, lane, outcome, waited, waited_awake, ran, ran_awake, peak, peaked_awake, estimate)
           values
             ($now, $task, $class, $lane, $outcome, $waited, $waitedAwake, $ran, $ranAwake, $peak, $peakedAwake, $estimate)`,
        )
        .run({
          ...finished,
          lane: LANE_IN_STORE,
          task: task.text,
          now,
          waited: waited.wall,
          waitedAwake: waited.awake,
          ran: ran?.wall ?? null,
          ranAwake: ran?.awake ?? null,
        });
      SESSION.write(db(), lastInsertRowid, { session });
      if (strain) rememberStrain(db(), lastInsertRowid, strain);
      if (pressureAtStart) START.write(db(), lastInsertRowid, { pressure: pressureAtStart });
      if (processor !== null) PROCESSOR.write(db(), lastInsertRowid, { used: processor });
      removeStale(db(), "history", recent);
      for (const { prune } of ANNEX_TABLES) db().run(prune);
    },
  };
}
