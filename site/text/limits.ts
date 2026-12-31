import type { Shown } from "../shown.ts";
import type { Words } from "./words.ts";

/** Which agents Menisk was run inside, and how many it was not: the agents are the program's. */
export function triedSaid(words: Words, agents: Shown["agents"]): string {
  const tried = agents.filter((agent) => agent.tried).map(({ name }) => name);
  const names = new Intl.ListFormat(words.language, { type: "conjunction" }).format(tried);
  return words.install.limits.tried(names, words.count(agents.length - tried.length));
}
