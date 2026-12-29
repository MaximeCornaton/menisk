import type { AgentHook } from "../app/hook-state.ts";
import { type Block, b, type Inline, v } from "./terminal/blocks.ts";

/**
 * Which agents are asked to queue, and which are not, in one line of `status`. Only a `person` is told what to run:
 * an agent that reads through a pipe would take it for an order.
 */
export function hookedLine(agents: readonly AgentHook[], person: boolean): Block {
  const on = agents.flatMap((agent) => (agent.hook === "on" ? [agent] : []));
  const none = agents.flatMap((agent) => (agent.hook === "none" ? [agent] : []));
  const addable = none.filter((agent) => agent.installLeaves === undefined);
  const install = person ? ": menisk install adds the hook" : "";
  const names = (those: readonly AgentHook[]) => those.map(({ name }) => name).join(", ");

  const head = (): string[] => {
    if (on.length > 0) {
      const rest = addable.length > 0 ? [`Not hooked: ${names(addable)}${install}.`] : [];
      return [`Hooked: ${names(on)}.`, ...rest];
    }
    const toSay = agents.some((agent) => agent.hook === "off" || agent.hook === "unread");
    if (toSay && addable.length === 0) return [];
    // With no agent found, there is nothing for install to add to.
    return [`No agent is hooked${addable.length > 0 ? install : ""}.`];
  };
  const missing = on.find((agent) => agent.missingProgram)?.missingProgram;
  const said: Inline[] = [
    ...[
      ...head(),
      ...on.flatMap((agent) => (agent.onceWritten ? [agent.onceWritten] : [])),
      ...agents.flatMap((agent) => {
        if (agent.hook === "off") return [`Hooks are off in ${agent.name} (${agent.because}).`];
        return agent.hook === "unread" ? [`The hooks of ${agent.name} could not be read.`] : [];
      }),
      ...none.flatMap((agent) =>
        agent.installLeaves
          ? [`menisk install leaves the file of ${agent.name} as it is (${agent.installLeaves}).`]
          : [],
      ),
    ].map((sentence) => [sentence]),
    ...(missing ? [["The program the hook runs, ", v.path(missing), ", is not there."]] : []),
  ];
  return b.note(said.flatMap((sentence, index) => (index ? [" ", ...sentence] : sentence)));
}
