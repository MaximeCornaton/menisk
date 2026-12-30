import { type Conversation, canBeDefined } from "../adapters/claude-transcripts.ts";
import type { UsageStore } from "../adapters/usage-store.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import type { Call } from "../domain/call.ts";
import { type OneHourSaving, oneHourCache } from "../domain/one-hour-cache.ts";
import type { Window } from "../domain/retention.ts";
import { type Usage, type UsageGroup, usageBy } from "../domain/usage.ts";
import { blocking } from "./while-busy.ts";

type KeyOf = (call: Call, conversation: Conversation | undefined) => string;

/** What the type of a call is when no subagent made it. */
const MAIN_SESSION = "main session";

/** The ways to split the usage. */
export const SPLITS = {
  session: (call, conversation) => conversation?.session ?? call.conversation,
  agent: (call) => call.conversation,
  type: (_, conversation) =>
    conversation?.kind === "subagent" ? conversation.agentType || "subagent" : MAIN_SESSION,
  model: (call) => call.model,
} satisfies Record<string, KeyOf>;

export type Split = keyof typeof SPLITS;

/** A saving, and who it is of: a main conversation takes its cache from a setting, a subagent from its definition. */
export type AdvisedCache = OneHourSaving & Pick<Conversation, "kind">;

export interface TokenReport {
  total: Usage | undefined;
  groups: (UsageGroup & { label: string })[];
  /**
   * The types that would have cost less with a cache of one hour, among those whose cache a person can choose: none
   * when the list is empty, not judged when there is no list.
   */
  oneHourCache: AdvisedCache[] | undefined;
}

/** Whether a person can choose the cache of a conversation: by a setting for a main one, by its definition for an agent. */
const cacheCanBeChosen = (conversation: Conversation | undefined): boolean =>
  conversation !== undefined && (conversation.kind === "session" || canBeDefined(conversation));

export function tokenReport(
  store: UsageStore,
  acts: Acts<RecordedName>,
  window: Window,
  split: Split,
): TokenReport {
  const { calls, conversations } = acts.run("usageReport", (act) =>
    blocking(act, (attempt) =>
      store.act(attempt, () => ({
        calls: store.callsSince(window.since),
        conversations: store.conversations(),
      })),
    ),
  );
  const keyIn = (by: Split) => {
    const keyOf: KeyOf = SPLITS[by];
    return (call: Call) => keyOf(call, conversations.get(call.conversation));
  };
  return {
    total: usageBy(calls, window.since, () => "total")[0]?.usage,
    groups: usageBy(calls, window.since, keyIn(split)).map((group) => ({
      ...group,
      label: conversations.get(group.key)?.title || group.key,
    })),
    oneHourCache: oneHourCache(
      calls.filter((call) => cacheCanBeChosen(conversations.get(call.conversation))),
      window,
      keyIn("type"),
    )?.map((one) => ({ ...one, kind: one.type === MAIN_SESSION ? "session" : "subagent" })),
  };
}
