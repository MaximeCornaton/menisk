import { homedir } from "node:os";
import { join } from "node:path";
import { AGENTS, type Agent, hooksFile } from "../adapters/agents.ts";
import { installHook } from "../app/install-hook.ts";
import { noArguments } from "./arguments.ts";
import { tilde } from "./format.ts";
import { copyKept, HOOK_BY_HAND, notDone } from "./hook-words.ts";

export const INSTALL_HELP = `menisk install
  Adds the hook of Menisk to the hooks of each coding agent it finds (Claude Code, Codex), after saving a copy of the file. Run twice, it changes nothing.`;

/** One line for each agent found, whether menisk is in the PATH, one command to try. */
export function install(args: string[]): string {
  noArguments("install", args);
  const home = homedir();
  const lines = AGENTS.flatMap((agent) => {
    const line = installIn(agent, home);
    return line ? [line] : [];
  });
  const inPath = (process.env.PATH ?? "").split(":").includes(join(home, ".local", "bin"));
  return [
    ...(lines.length > 0 ? lines : [nobody(home)]),
    inPath
      ? "~/.local/bin is in your PATH."
      : '~/.local/bin is not in your PATH: add this to your shell profile: export PATH="$HOME/.local/bin:$PATH"',
    `Try: ${inPath ? "menisk" : "~/.local/bin/menisk"} status`,
  ].join("\n");
}

/** Undefined when the agent is not on this machine: it is not mentioned. */
function installIn(agent: Agent, home: string): string | undefined {
  const file = tilde(hooksFile(agent), home);
  const done = installHook(hooksFile(agent));
  if (done.status === "no-claude") return undefined;
  if (done.status === "left") {
    return notDone(done, file, `To use the hook, add this to it by hand: ${HOOK_BY_HAND}`);
  }
  const said = {
    added: `Added the Menisk hook to ${file}${copyKept(done.copy, home)}.`,
    updated: `Updated the Menisk hook in ${file}${copyKept(done.copy, home)}.`,
    already: `The Menisk hook is already in ${file}.`,
  }[done.status];
  const hooksOff =
    done.hooksOff && agent.disableAllHooks
      ? ` Your ${agent.name} settings turn every hook off (disableAllHooks): it will not run until you turn them on.`
      : "";
  const step = done.status === "already" || !agent.afterInstall ? "" : ` ${agent.afterInstall}`;
  return said + hooksOff + step;
}

const nobody = (home: string) =>
  `No coding agent was found (${AGENTS.map((agent) => `no ${tilde(agent.folder(), home)}`).join(", ")}), so no hook was added. The queue works without it; run menisk install again once ${AGENTS.map((agent) => agent.name).join(" or ")} is there.`;
