import type { StuckPrograms } from "../app/stuck-programs.ts";
import { type Block, b, v } from "./terminal/blocks.ts";

/** Said to a person only: to quit an application is theirs to decide, and an agent would take it for an order. */
export function stuckNotice({ programs, used, usedComplete, apps }: StuckPrograms): Block {
  const alone = programs === 1;
  return b.warning([
    `${programs} ${alone ? "program has ended and still holds" : "programs have ended and still hold"} `,
    v.used({ gb: used, complete: usedComplete }),
    `, and no signal can free ${alone ? "it" : "them"}. ${whatFrees(apps)}`,
  ]);
}

function whatFrees(apps: readonly string[]): string {
  if (apps.length === 0) return "A restart of the computer does.";
  const quit = apps.length === 1 ? "quit it" : "quit them";
  return `Started from ${apps.join(" and ")}: ${quit}, or restart the computer.`;
}
