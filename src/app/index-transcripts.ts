import { findTranscripts, readTranscript } from "../adapters/claude-transcripts.ts";
import type { UsageStore } from "../adapters/usage-store.ts";

/** Brings the index up to date: only what was written since the last run is read. */
export function indexTranscripts(root: string, store: UsageStore): void {
  for (const { path, size, conversation } of findTranscripts(root)) {
    const known = store.nextRead(path);
    if (known === size) continue;
    // A transcript only grows; a shorter one was rewritten and is read again from its start.
    const from = known > size ? 0 : known;
    store.transaction(() => {
      store.saveConversation(conversation);
      const next = readTranscript(path, from, (record) => {
        if ("call" in record) store.saveCall({ ...record.call, conversation: conversation.id });
        else store.saveConversation({ ...conversation, title: record.title });
      });
      store.saveNextRead(path, next);
    });
  }
}
