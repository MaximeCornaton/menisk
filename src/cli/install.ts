import { homedir } from "node:os";
import { join } from "node:path";
import { AGENTS } from "../adapters/agents/here.ts";
import { type Agent, hooksFile } from "../adapters/agents/index.ts";
import { programHome } from "../adapters/program-home.ts";
import { installHook } from "../app/install-hook.ts";
import { noArguments } from "./arguments.ts";
import { tilde } from "./format.ts";
import { copyKept, hookByHand, notDone } from "./hook-words.ts";
import { isInPath, pathLine, programFile } from "./program-words.ts";

export const INSTALL_HELP = `menisk install
  Adds the hook of Menisk to the hooks of each coding agent it finds (${AGENTS.map((agent) => agent.name).join(", ")}), after saving a copy of the file. Run twice, it changes nothing.`;

/** One line for each agent found, whether menisk is in the PATH, one command to try. */
export function install(args: string[], agents: readonly Agent[] = AGENTS): string {
  noArguments("install", args);
  const home = homedir();
  const lines = agents.flatMap((agent) => {
    const line = installIn(agent, home);
    return line ? [line] : [];
  });
  const where = programHome(process.env, home);
  const folder = join(where, ".local", "bin");
  const inPath = isInPath(process.env.PATH, where);
  return [
    ...(lines.length > 0 ? lines : [nobody(agents, home)]),
    pathLine(inPath, folder, home),
    `Try: ${inPath ? "menisk" : programFile(folder, home)} status`,
  ].join("\n");
}

/** Undefined when the agent is not on this machine: it is not mentioned. */
function installIn(agent: Agent, home: string): string | undefined {
  const file = tilde(hooksFile(agent), home);
  const done = installHook(agent);
  if (done.status === "no-agent") return undefined;
  if (done.status === "left") {
    return notDone(
      done,
      file,
      (where) => `To use the hook, add this to ${where} by hand: ${hookByHand(agent.shape)}`,
      home,
    );
  }
  const said = {
    added: `Added the Menisk hook to ${file}${copyKept(done.copy, home)}.`,
    updated: `Updated the Menisk hook in ${file}${copyKept(done.copy, home)}.`,
    already: `The Menisk hook is already in ${file}.`,
  }[done.status];
  const hooksOff = done.off
    ? ` Your ${agent.name} settings turn every hook off (${done.off}): it will not run until you turn them on.`
    : "";
  const step = done.status === "already" || !agent.afterInstall ? "" : ` ${agent.afterInstall}`;
  return said + hooksOff + step;
}

const nobody = (agents: readonly Agent[], home: string) =>
  `No coding agent was found (${agents.map((agent) => `no ${tilde(agent.folder(), home)}`).join(", ")}), so no hook was added. The queue works without it; run menisk install again once one of ${agents.map((agent) => agent.name).join(", ")} is there.`;
