import { findTranscripts, readTranscript } from "../adapters/claude-transcripts.ts";
import type { UsageStore } from "../adapters/usage-store.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import { blocking } from "./while-busy.ts";

/**
 * Brings the index up to date: only what was written since the last run is read. Each transcript is one act, from
 * where its reading starts to where it ends, so that two processes that index at once take turns and none reads a
 * transcript from a place the other has moved.
 */
export function indexTranscripts(root: string, store: UsageStore, acts: Acts<RecordedName>): void {
  for (const { path, size, conversation } of findTranscripts(root)) {
    acts.run("usage", (act) =>
      blocking(act, (attempt) =>
        store.act(attempt, () => {
          const known = store.nextRead(path);
          if (known === size) return;
          // A transcript only grows; a shorter one was rewritten and is read again from its start.
          const from = known > size ? 0 : known;
          store.saveConversation(conversation);
          const next = readTranscript(path, from, (record) => {
            if ("call" in record) store.saveCall({ ...record.call, conversation: conversation.id });
            else store.saveConversation({ ...conversation, title: record.title });
          });
          store.saveNextRead(path, next);
        }),
      ),
    );
  }
}
