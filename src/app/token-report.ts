import type { Conversation } from "../adapters/claude-transcripts.ts";
import type { UsageStore } from "../adapters/usage-store.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import type { Call } from "../domain/call.ts";
import { type Usage, type UsageGroup, usageBy } from "../domain/usage.ts";
import { blocking } from "./while-busy.ts";

type KeyOf = (call: Call, conversation: Conversation | undefined) => string;

/** The ways to split the usage. */
export const SPLITS = {
  session: (call, conversation) => conversation?.session ?? call.conversation,
  agent: (call) => call.conversation,
  type: (_, conversation) =>
    conversation?.kind === "subagent" ? conversation.agentType || "subagent" : "main session",
  model: (call) => call.model,
} satisfies Record<string, KeyOf>;

export type Split = keyof typeof SPLITS;

export interface TokenReport {
  total: Usage | undefined;
  groups: (UsageGroup & { label: string })[];
}

export function tokenReport(
  store: UsageStore,
  acts: Acts<RecordedName>,
  since: number,
  split: Split,
): TokenReport {
  const { calls, conversations } = acts.run("usageReport", (act) =>
    blocking(act, (attempt) =>
      store.act(attempt, () => ({
        calls: store.callsSince(since),
        conversations: store.conversations(),
      })),
    ),
  );
  const keyOf: KeyOf = SPLITS[split];
  return {
    total: usageBy(calls, since, () => "total")[0]?.usage,
    groups: usageBy(calls, since, (call) => keyOf(call, conversations.get(call.conversation))).map(
      (group) => ({ ...group, label: conversations.get(group.key)?.title || group.key }),
    ),
  };
}
