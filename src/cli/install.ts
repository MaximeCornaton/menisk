import { homedir } from "node:os";
import { join } from "node:path";
import { AGENTS, type Agent, hooksFile } from "../adapters/agents/index.ts";
import { folderIfThere } from "../adapters/folder.ts";
import { installHook } from "../app/install-hook.ts";
import { refusalsOn } from "../app/refusals-on.ts";
import { PROGRAM_FOLDER, PROGRAM_IN_HOME } from "../domain/places.ts";
import { MENISK, SOURCE } from "../domain/project.ts";
import { noArguments } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { copyKept, hookByHand, hookSummary, leftAsIs } from "./hook-words.ts";
import { unreadBlocks } from "./refusal-words.ts";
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
  const inPath = (process.env.PATH ?? "").split(":").includes(join(home, PROGRAM_FOLDER));
  const unread = refusalsOn(folderIfThere(), agents).unread();
  return { doc: [...installDoc(results, agents, home, inPath), ...unreadBlocks(unread)] };
}

export function installDoc(
  results: Result[],
  agents: readonly Agent[],
  home: string,
  inPath: boolean,
): Doc {
  const bin = join(home, PROGRAM_FOLDER);
  return [
    ...(results.length === 0 ? nobody(agents) : found(results)),
    ...(inPath
      ? []
      : [
          b.warning([
            v.path(bin),
            " is not in your PATH. Add this to your shell profile: ",
            v.name(`export PATH="$HOME/${PROGRAM_FOLDER}:$PATH"`),
          ]),
        ]),
    b.facts([
      { label: "Next", text: [v.name(`${inPath ? MENISK : `~/${PROGRAM_IN_HOME}`} status`)] },
    ]),
    ...(isFirst(results)
      ? [b.note(["If Menisk helps you, a star helps others find it: ", SOURCE])]
      : []),
  ];
}

/** Whether Menisk comes to this machine: an update, which ends here too, asks for nothing. */
const isFirst = (results: readonly Result[]) =>
  results.length > 0 && results.every(({ done }) => done.status === "added");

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
  const summary = hookSummary(results, [
    ["added", (agents) => `Added the Menisk hook to ${agents}.`],
    ["updated", (agents) => `Updated the Menisk hook in ${agents}.`],
    ["already", (agents) => `The Menisk hook was already in ${agents}.`],
  ]);
  const doing = results.some(({ done }) => done.status === "left" || ("off" in done && done.off));
  return [b.summary([summary], doing ? "plain" : "good"), b.facts(results.map(factOf))];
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
        [agent.permissionRules],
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
  const todo: Inline[] =
    done.status === "already" || agent.onceWritten === undefined ? [] : [[agent.onceWritten]];
  return {
    label,
    mark: done.off ? "attention" : "done",
    text: [v.path(file)],
    detail: [
      ...(done.status === "already" ? [["already there"]] : []),
      ...copyKept(done.copy),
      ...off,
      ...todo,
      [agent.permissionRules],
    ],
  };
}
