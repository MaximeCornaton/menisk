import type { AgentHook } from "../app/hook-state.ts";
import { type Block, b } from "./terminal/blocks.ts";

/**
 * Which agents are asked to queue, in one line of `status`. Only a `person` is told what to run: an agent
 * that reads through a pipe would take it for an order.
 */
export function hookedLine(agents: readonly AgentHook[], person: boolean): Block {
  const on = agents.filter((agent) => agent.hook === "on").map((agent) => agent.name);
  const said = [
    ...(on.length > 0 ? [`Hooked: ${on.join(", ")}.`] : []),
    ...agents.flatMap((agent) => {
      if (agent.hook === "off") return [`Hooks are off in ${agent.name} (${agent.because}).`];
      return agent.hook === "unread" ? [`The hooks of ${agent.name} could not be read.`] : [];
    }),
  ];
  if (said.length > 0) return b.note([said.join(" ")]);
  return b.note([`No agent is hooked${person ? ": menisk install adds the hook" : ""}.`]);
}
