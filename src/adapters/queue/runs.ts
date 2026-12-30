import {
  NO_PAST,
  PASSES_TO_TRUST,
  type Past,
  REMEMBERED_RUNS,
  type Run,
} from "../../domain/estimate.ts";
import type { Runs, RunsReading } from "../../domain/stored-queue.ts";
import { plainOf, shapeOf } from "../../domain/task.ts";
import type { Handle } from "../connections.ts";
import { type Db, hasShape, isMade } from "./queue-schema.ts";

/**
 * The ids of the runs remembered of those that `by` names: the last `$recent`, and the last `$proofs` that showed the
 * need (`Run.showsNeed`, kept in `passed`).
 */
function rememberedIds(by: "task" | "shape"): string {
  return `select id from (select id from run where ${by} = $${by} order by id desc limit $recent)
    union select id from (select id from run where ${by} = $${by} and passed = 1 order by id desc limit $proofs)`;
}

const REMEMBERED = { recent: REMEMBERED_RUNS, proofs: PASSES_TO_TRUST };

/** What the runs of a task taught: nothing from a file with no `run` table (empty, or made by something else). */
function storedPastOf(db: Handle, task: string): Past {
  return isMade(db, "run") ? pastIn(db, task) : NO_PAST;
}

function pastIn(db: Handle, task: string): Past {
  const plain = plainOf(task);
  return {
    own: runsIn(db, task),
    behind: plain === undefined ? [] : runsIn(db, plain),
    alike: hasShape(db) ? alikeIn(db, task) : [],
  };
}

function toRuns(rows: { peak: number; passed: number }[]): Run[] {
  // The column keeps the name older versions read: they trust a run by it too, so 0 is right for them as well.
  return rows.map(({ peak, passed }) => ({ peak, showsNeed: passed === 1 }));
}

function runsIn(db: Handle, task: string): Run[] {
  return toRuns(
    db
      .query<{ peak: number; passed: number }, [string]>(
        "select peak, passed from run where task = ? order by id",
      )
      .all(task),
  );
}

/** Read as remembered, never pruned: the pruning of each task keeps what every kind remembers. */
export const ALIKE_RUNS = `select peak, passed from run where id in (${rememberedIds("shape")}) order by id desc`;

function alikeIn(db: Handle, task: string): Run[] {
  return toRuns(
    db
      .query<{ peak: number; passed: number }, [{ shape: string } & typeof REMEMBERED]>(ALIKE_RUNS)
      .all({ shape: shapeOf(task), ...REMEMBERED }),
  );
}

export function runsReading(db: Db): RunsReading {
  return {
    past(task) {
      return storedPastOf(db(), task);
    },
  };
}

export function runsStore(db: Db): Runs {
  return {
    ...runsReading(db),
    saveRun({ text: task }, { peak, showsNeed }) {
      db()
        .query("insert into run (task, shape, peak, passed) values (?, ?, ?, ?)")
        .run(task, shapeOf(task), peak, showsNeed ? 1 : 0);
      db()
        .query(`delete from run where task = $task and id not in (${rememberedIds("task")})`)
        .run({ task, ...REMEMBERED });
    },
  };
}
