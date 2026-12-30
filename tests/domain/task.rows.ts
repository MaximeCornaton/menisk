// The type-level rows of what the queue keeps of a command: the store takes a `Task` and a `ShownLine`, which only
// `taskOf` and `displayOf` make, of a hidden line. A plain text never reaches a row.

import type { HiddenLine } from "../../src/domain/redaction.ts";
import type { JobFacts, NewJob, Remembered, StoredQueue } from "../../src/domain/stored-queue.ts";
import type { displayOf, ShownLine, Task, taskOf } from "../../src/domain/task.ts";
import type { Expect, IsAssignable, Refused } from "./rows.ts";

type Added = Parameters<StoredQueue["jobs"]["add"]>[0];
type Saved = Parameters<StoredQueue["runs"]["saveRun"]>[0];
type TaskSource = Parameters<typeof taskOf>[0];
type LineSource = Parameters<typeof displayOf>[0];

export type Rows = [
  // A plain text, and a shape that looks like one of the two, is neither.
  Expect<Refused<string, JobFacts["task"]>>,
  Expect<Refused<string, JobFacts["line"]>>,
  Expect<Refused<string, Remembered["task"]>>,
  Expect<Refused<{ text: string }, Task>>,
  Expect<Refused<{ text: string }, ShownLine>>,
  Expect<Refused<{ text: string }, Saved>>,
  Expect<Refused<Omit<NewJob, "task"> & { task: string }, Added>>,
  Expect<Refused<Omit<NewJob, "line"> & { line: string }, Added>>,
  // Both are made of a hidden line, and of no other words.
  Expect<Refused<{ raw: readonly string[] }, HiddenLine>>,
  Expect<Refused<{ raw: readonly string[] }, TaskSource>>,
  Expect<Refused<{ raw: readonly string[] }, LineSource>>,
  // Controls: what must be accepted.
  Expect<IsAssignable<Task, JobFacts["task"]>>,
  Expect<IsAssignable<ShownLine, JobFacts["line"]>>,
  Expect<IsAssignable<Task, Remembered["task"]>>,
  Expect<IsAssignable<Task, Saved>>,
  Expect<IsAssignable<NewJob, Added>>,
  Expect<IsAssignable<HiddenLine, TaskSource>>,
  Expect<IsAssignable<HiddenLine, LineSource>>,
];
