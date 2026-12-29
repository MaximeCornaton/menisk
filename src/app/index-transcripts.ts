import {
  findTranscripts,
  type Slice,
  type TranscriptFile,
  transcriptSlices,
  unlessUnread,
} from "../adapters/claude-transcripts.ts";
import type { UsageStore } from "../adapters/usage-store.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import { blocking } from "./while-busy.ts";

/**
 * How many rows one transaction of the index writes at most, so that how long it holds the index is bounded. A slice of
 * a transcript is never split: one that holds more is written alone.
 */
export const BATCH_ROWS = 2_000;

/** The rows a slice writes beside those of its records: its conversation and where the next read starts. */
const OWN_ROWS = 2;

/**
 * How many times a run goes over the transcripts at most. It goes again when another run has moved one it had read,
 * for what was appended since that run read it.
 */
export const MOST_PASSES = 3;

/** A slice that was read of one transcript and is still to be written. */
interface Addition extends Slice {
  transcript: TranscriptFile;
  /** Where the index left the transcript before this slice. */
  known: number;
}

/** A transcript only grows; a shorter one was rewritten and is read again from its start. */
function* additionsOf(transcript: TranscriptFile, known: number): Generator<Addition, void> {
  let left = known;
  const from = known > transcript.size ? 0 : known;
  for (const slice of transcriptSlices(transcript.path, from)) {
    yield { ...slice, transcript, known: left };
    left = slice.next;
  }
}

/**
 * Writes one addition, unless another process has moved the transcript since it was read, which is what it answers:
 * `false` when nothing was written.
 */
function save(store: UsageStore, { transcript, known, next, records }: Addition): boolean {
  const { path, conversation } = transcript;
  if (store.nextRead(path) !== known) return false;
  store.saveConversation(conversation);
  for (const record of records) {
    if ("call" in record) store.saveCall({ ...record.call, conversation: conversation.id });
    else store.saveConversation({ ...conversation, title: record.title });
  }
  store.saveNextRead(path, next);
  return true;
}

interface Pass {
  /** Another process moved a transcript that this pass had read: what it read of it was not written. */
  moved: boolean;
  /** What could not be read, one line each. */
  unread: ReadonlySet<string>;
}

/** Goes once over all the transcripts. */
function indexPass(root: string, store: UsageStore, inIndex: <T>(work: () => T) => T): Pass {
  const unread = new Set<string>();
  let batch: Addition[] = [];
  let rows = 0;
  let moved = false;
  const writeBatch = () => {
    const additions = batch;
    batch = [];
    rows = 0;
    if (additions.length === 0) return;
    inIndex(() => {
      for (const addition of additions) if (!save(store, addition)) moved = true;
    });
  };

  const transcripts = findTranscripts(root, unread);
  const nextRead = inIndex(() => store.nextReads());
  for (const transcript of transcripts) {
    const known = nextRead(transcript.path);
    if (known === transcript.size) continue;
    unlessUnread(unread, () => {
      for (const addition of additionsOf(transcript, known)) {
        const added = addition.records.length + OWN_ROWS;
        if (rows + added > BATCH_ROWS) writeBatch();
        batch.push(addition);
        rows += added;
      }
    });
  }
  writeBatch();
  return { moved, unread };
}

/**
 * Brings the index up to date: only what was written since the last run is read. Transcripts are read while the index
 * is free, then written together, a batch in one act: what is committed stays when the run is stopped. Two processes
 * that index at once take turns to write, and neither writes from a place the other has moved. A transcript still moved
 * at the last pass keeps what the other process wrote: what was appended after that is read by the next run. What
 * cannot be read is passed over, and answered, one line each, as the last pass found it.
 */
export function indexTranscripts(
  root: string,
  store: UsageStore,
  acts: Acts<RecordedName>,
): string[] {
  const inIndex = <T>(work: () => T): T =>
    acts.run("usage", (act) => blocking(act, (attempt) => store.act(attempt, work)));
  let pass = indexPass(root, store, inIndex);
  for (let passes = 1; pass.moved && passes < MOST_PASSES; passes++) {
    pass = indexPass(root, store, inIndex);
  }
  return [...pass.unread];
}
