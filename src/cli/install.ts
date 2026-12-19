import { homedir } from "node:os";
import { join } from "node:path";
import { AGENTS } from "../adapters/agents/here.ts";
import { type Agent, hooksFile } from "../adapters/agents/index.ts";
import { programHome } from "../adapters/program-home.ts";
import { installHook } from "../app/install-hook.ts";
import { noArguments } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { copyKept, hookByHand, leftAsIs } from "./hook-words.ts";
import { isInPath, pathAdvice, programFile } from "./program-words.ts";
import { b, type Doc, type Fact, type Inline, type Report, v } from "./terminal/blocks.ts";

export const INSTALL_HELP: HelpEntry = {
  name: "install",
  about: `Adds the hook of Menisk to the hooks of each coding agent it finds (${AGENTS.map((agent) => agent.name).join(", ")}), after saving a copy of the file. Run twice, it changes nothing.`,
};

type Done = ReturnType<typeof installHook>;
type Result = { agent: Agent; file: string; done: Exclude<Done, { status: "no-agent" }> };

/** The hook in each agent found, whether menisk is in the PATH, one command to try. */
export function install(args: string[], agents: readonly Agent[] = AGENTS): Report {
  noArguments("install", args);
  const home = homedir();
  const results = agents.flatMap((agent): Result[] => {
    const done = installHook(agent);
    return done.status === "no-agent" ? [] : [{ agent, file: hooksFile(agent), done }];
  });
  // The program is where `$HOME` of the hook line says: Git Bash, on Windows, may not read the profile.
  const bin = join(programHome(process.env, home), ".local", "bin");
  return { doc: installDoc(results, agents, home, bin, isInPath(process.env.PATH, bin)) };
}

const agentsOf = (count: number) => `${count} coding agent${count === 1 ? "" : "s"}`;

function installDoc(
  results: Result[],
  agents: readonly Agent[],
  home: string,
  bin: string,
  inPath: boolean,
): Doc {
  return [
    ...(results.length === 0 ? nobody(agents) : found(results)),
    ...(inPath ? [] : [b.warning([v.path(bin), " is not in your PATH. ", ...pathAdvice(bin)])]),
    b.facts([
      { label: "Next", text: [v.name(`${inPath ? "menisk" : programFile(bin, home)} status`)] },
    ]),
  ];
}

const nobody = (agents: readonly Agent[]): Doc => [
  b.summary(["No coding agent was found, so no hook was added."]),
  b.note([
    "Looked for ",
    ...agents.flatMap((agent, at): Inline => [at ? ", " : "", v.path(agent.folder())]),
    `. The queue works without the hook: run `,
    v.name("menisk install"),
    ` again once one of ${agents.map((agent) => agent.name).join(", ")} is there.`,
  ]),
];

function found(results: Result[]): Doc {
  const count = (status: string) => results.filter(({ done }) => done.status === status).length;
  const said: [string, (n: number) => string][] = [
    ["added", (n) => `Added the Menisk hook to ${agentsOf(n)}.`],
    ["updated", (n) => `Updated the Menisk hook in ${agentsOf(n)}.`],
    ["already", (n) => `The Menisk hook was already in ${agentsOf(n)}.`],
    ["left", (n) => `Left ${agentsOf(n)} as ${n === 1 ? "it is" : "they are"}.`],
  ];
  const sentences = said.flatMap(([status, sentence]) =>
    count(status) ? [sentence(count(status))] : [],
  );
  const doing = results.some(({ done }) => done.status === "left" || ("off" in done && done.off));
  return [b.summary([sentences.join(" ")], doing ? "plain" : "good"), b.facts(results.map(factOf))];
}

function factOf({ agent, file, done }: Result): Fact {
  const label = agent.name;
  if (done.status === "left") {
    const { path, why, where } = leftAsIs(done, file);
    return {
      label,
      mark: "attention",
      text: [v.path(path)],
      detail: [
        why,
        ["To use the hook, add this to ", ...where, " by hand: ", v.name(hookByHand(agent.shape))],
      ],
    };
  }
  const off: Inline[] = done.off
    ? [
        [
          "Your ",
          agent.name,
          " settings turn every hook off (",
          v.name(done.off),
          "): it will not run until you turn them on.",
        ],
      ]
    : [];
  const after: Inline[] =
    done.status === "already" || !agent.afterInstall ? [] : [[agent.afterInstall]];
  return {
    label,
    mark: done.off ? "attention" : "done",
    text: [v.path(file)],
    detail: [
      ...(done.status === "already" ? [["already there"]] : []),
      ...copyKept(done.copy),
      ...off,
      ...after,
    ],
  };
}
