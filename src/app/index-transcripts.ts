import {
  findTranscripts,
  readTranscript,
  type TranscriptFile,
  type TranscriptRecord,
} from "../adapters/claude-transcripts.ts";
import type { UsageStore } from "../adapters/usage-store.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import { blocking } from "./while-busy.ts";

/**
 * How many rows one transaction of the index writes at most, so that how long it holds the index is bounded. A
 * transcript is never split: one that holds more is written alone.
 */
export const BATCH_ROWS = 2_000;

/** The rows a transcript writes beside those of its records: its conversation and where its next read starts. */
const OWN_ROWS = 2;

/** What was read of one transcript and is still to be written. */
interface Addition {
  transcript: TranscriptFile;
  /** Where the index said to read from, before it was read. */
  known: number;
  next: number;
  records: TranscriptRecord[];
}

/** A transcript only grows; a shorter one was rewritten and is read again from its start. */
function readAddition(transcript: TranscriptFile, known: number): Addition {
  const records: TranscriptRecord[] = [];
  const from = known > transcript.size ? 0 : known;
  const next = readTranscript(transcript.path, from, (record) => records.push(record));
  return { transcript, known, next, records };
}

/** Writes one addition, unless another process has moved the transcript since it was read: that one indexed it. */
function save(store: UsageStore, { transcript, known, next, records }: Addition): void {
  const { path, conversation } = transcript;
  if (store.nextRead(path) !== known) return;
  store.saveConversation(conversation);
  for (const record of records) {
    if ("call" in record) store.saveCall({ ...record.call, conversation: conversation.id });
    else store.saveConversation({ ...conversation, title: record.title });
  }
  store.saveNextRead(path, next);
}

/**
 * Brings the index up to date: only what was written since the last run is read. Transcripts are read while the index
 * is free, then written together, a batch in one act: what is committed stays when the run is stopped. Two processes
 * that index at once take turns to write, and neither writes from a place the other has moved.
 */
export function indexTranscripts(root: string, store: UsageStore, acts: Acts<RecordedName>): void {
  const inIndex = <T>(work: () => T): T =>
    acts.run("usage", (act) => blocking(act, (attempt) => store.act(attempt, work)));
  let batch: Addition[] = [];
  let rows = 0;
  const writeBatch = () => {
    if (batch.length === 0) return;
    inIndex(() => {
      for (const addition of batch) save(store, addition);
    });
    batch = [];
    rows = 0;
  };

  const transcripts = findTranscripts(root);
  const positions = inIndex(() => store.positions());
  for (const transcript of transcripts) {
    const known = positions.get(transcript.path) ?? 0;
    if (known === transcript.size) continue;
    let addition: Addition;
    try {
      addition = readAddition(transcript, known);
    } catch (error) {
      // One transcript that cannot be read does not lose what was read before it.
      writeBatch();
      throw error;
    }
    const added = addition.records.length + OWN_ROWS;
    if (rows + added > BATCH_ROWS) writeBatch();
    batch.push(addition);
    rows += added;
  }
  writeBatch();
}
